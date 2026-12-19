import MetalKit
import WebKit

/// A translucent WKWebView sits above this surface. Only small, normalized
/// control values cross the bridge. The GPU generates the water at display time.
@MainActor
final class TideView: UIView, WKScriptMessageHandler, MTKViewDelegate {
    private typealias Vector = SIMD4<Float>
    private let surface: MTKView
    private let commands: MTLCommandQueue
    private let pipeline: MTLRenderPipelineState

    // Mirror the Metal Scene structure. Fixed storage also bounds chord cost.
    private var uniforms = Array(repeating: Vector.zero, count: 6 + 8)
    private static let colors: [(Vector, Vector)] = [
        (Vector(0.28, 0.68, 1, 0), Vector(0.81, 0.47, 1, 0)),
        (Vector(1, 0.58, 0.27, 0), Vector(1, 0.19, 0.36, 0)),
        (Vector(0.18, 0.86, 1, 0), Vector(0.33, 0.38, 1, 0)),
        (Vector(0.19, 0.92, 0.74, 0), Vector(0.84, 0.99, 0.52, 0))
    ]
    private var voice = 0
    private var motionTarget = Vector(0.5, 0.5, 0, 0)
    private var lastFrame: CFTimeInterval?
    private var lastInput: CFTimeInterval = 0
    private var reduced = UIAccessibility.isReduceMotionEnabled

    var isActive = true {
        didSet { updatePlayback() }
    }

    init?(device: MTLDevice? = MTLCreateSystemDefaultDevice()) {
        guard let gpu = device,
              let commands = gpu.makeCommandQueue() else { return nil }
        do {
            let library = try gpu.makeLibrary(source: Self.shader, options: nil)
            let descriptor = MTLRenderPipelineDescriptor()
            descriptor.vertexFunction = library.makeFunction(name: "tideVertex")
            descriptor.fragmentFunction = library.makeFunction(name: "tideFragment")
            descriptor.colorAttachments[0].pixelFormat = .bgra8Unorm
            pipeline = try gpu.makeRenderPipelineState(descriptor: descriptor)
        } catch {
            #if DEBUG
            print("InstruPhone Metal fallback", error)
            #endif
            return nil
        }
        self.commands = commands
        surface = MTKView(frame: .zero, device: gpu)
        super.init(frame: .zero)
        isUserInteractionEnabled = false
        surface.isPaused = true
        surface.autoResizeDrawable = false
        surface.preferredFramesPerSecond = 30
        uniforms[2] = Vector(0, 0.5, 0, reduced ? 1 : 0)
        uniforms[3] = motionTarget
        uniforms[4] = Self.colors[0].0
        uniforms[5] = Self.colors[0].1
        surface.delegate = self
        addSubview(surface)
    }

    required init?(coder: NSCoder) { nil }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.width > 0, bounds.height > 0 else { return }
        surface.frame = bounds
        // The foreground carries the detail. Limit the water to 0.8 megapixels.
        let scale = min(1.5, sqrt(800_000 / (bounds.width * bounds.height)))
        surface.drawableSize = CGSize(width: (bounds.width * scale).rounded(),
                                      height: (bounds.height * scale).rounded())
        if reduced && isActive { surface.draw() }
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        updatePlayback()
    }

    private func updatePlayback() {
        lastFrame = nil
        surface.isPaused = window == nil || !isActive || reduced
        if reduced && window != nil && isActive { surface.draw() }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "tide", message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any] else { return }
        func unit(_ name: String, _ fallback: Float = 0) -> Float {
            let value = (body[name] as? NSNumber)?.floatValue ?? fallback
            return min(1, max(0, value))
        }
        let previousVoice = voice
        let previousCount = uniforms[0].z
        voice = min(3, max(0, body["voice"] as? Int ?? 0))
        let freeze = (body["reduced"] as? Bool == true) || UIAccessibility.isReduceMotionEnabled
        uniforms[1] = Vector(unit("level"), unit("low"), unit("high"), unit("attack"))
        uniforms[2] = Vector(unit("pressure"), unit("light", 0.5), unit("movement"), freeze ? 1 : 0)
        motionTarget = Vector(unit("tilt", 0.5), unit("roll", 0.5), unit("rotation"), 0)
        let points = body["points"] as? [[NSNumber]] ?? []
        var count = 0
        for p in points.prefix(8) where p.count == 4 {
            let values = Vector(p[0].floatValue, p[1].floatValue, p[2].floatValue, p[3].floatValue)
            uniforms[6 + count] = simd_clamp(values, .zero, Vector(1, 1, 1, 8))
            count += 1
        }
        uniforms[0].z = Float(count)
        lastInput = CACurrentMediaTime()
        if freeze != reduced {
            reduced = freeze
            updatePlayback()
        } else if reduced && isActive && window != nil &&
                    (voice != previousVoice || previousCount != Float(count) ||
                     lastInput - (lastFrame ?? 0) >= 1.0 / 15.0) {
            surface.draw()
        }
    }

    func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

    func draw(in view: MTKView) {
        guard isActive, !view.bounds.isEmpty, let pass = view.currentRenderPassDescriptor,
              let drawable = view.currentDrawable, let command = commands.makeCommandBuffer() else { return }
        let now = CACurrentMediaTime()
        let dt = Float(min(0.1, now - (lastFrame ?? now)))
        lastFrame = now
        if now - lastInput > 0.6 {
            uniforms[0].z = 0
            uniforms[1] = .zero
            uniforms[2] = Vector(0, 0.5, 0, reduced ? 1 : 0)
            motionTarget = Vector(0.5, 0.5, 0, 0)
        }
        let playing = uniforms[0].z > 0 || uniforms[1].x > 0.08
        let fps = playing && !ProcessInfo.processInfo.isLowPowerModeEnabled ? 60 : 30
        if view.preferredFramesPerSecond != fps { view.preferredFramesPerSecond = fps }

        let h = Float(drawable.texture.height)
        uniforms[0].x = Float(drawable.texture.width) / h
        // Keep the camera and clock independent of gestures. Only the local
        // reflected light follows motion, filtered at display cadence.
        if !reduced { uniforms[0].y += dt }
        uniforms[3] += (motionTarget - uniforms[3]) * (1 - exp(-dt / 0.14))
        uniforms[0].w = 1 / h
        let (tint, glint) = Self.colors[voice]
        let blend: Float = reduced ? 1 : 1 - exp(-9 * dt)
        uniforms[4] += (tint - uniforms[4]) * blend
        uniforms[5] += (glint - uniforms[5]) * blend

        pass.colorAttachments[0].loadAction = .dontCare
        guard let encoder = command.makeRenderCommandEncoder(descriptor: pass) else { return }
        encoder.setRenderPipelineState(pipeline)
        uniforms.withUnsafeBytes { bytes in
            encoder.setFragmentBytes(bytes.baseAddress!, length: bytes.count, index: 0)
        }
        encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
        encoder.endEncoding()
        command.present(drawable)
        command.commit()
    }

    // Compile the self-contained MSL source with the on-device Metal runtime.
    private static let shader = """
    #include <metal_stdlib>
    using namespace metal;

    struct Vertex { float4 position [[position]]; float2 uv; };

    vertex Vertex tideVertex(uint id [[vertex_id]]) {
        const float2 uv = float2((id << 1) & 2, id & 2);
        return { float4(uv * float2(2, -2) + float2(-1, 1), 0, 1), uv };
    }

    struct Scene {
        float4 geometry;  // aspect, time, contact count, pixel height
        float4 audio;     // level, low, high, attack
        float4 controls;  // contact pressure, light, movement, reduced motion
        float4 motion;    // tilt, roll, rotation
        float4 tint;
        float4 glint;
        float4 fingers[8];
    };

    float3 randomCell(float2 cell) {
        float3 p = fract(cell.xyx * float3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.xxy + p.yxx) * p.zyx);
    }

    // Smooth, band-limited samples of the moving water surface.
    float surface(float x) {
        float a = floor(x);
        float2 p = fract(float2(a, a + 1.0) * 0.1031);
        p *= p + 33.33;
        float2 h = fract(p * (p + p));
        return mix(h.x, h.y, smoothstep(0.0, 1.0, fract(x)));
    }

    float dust(float2 p, float density, float time, float energy, float pixel) {
        p = p * density + float2(0, time * 0.12);
        float3 seed = randomCell(floor(p));
        float2 swim = sin(time * float2(0.25, 0.49) + seed.yx * 6.28);
        float2 d = fract(p) - (0.18 + 0.64 * seed.xy + 0.08 * swim);
        float r = max(density * pixel * 0.65, 0.006 + 0.009 * seed.z);
        float d2 = dot(d,d) / (r*r);
        float shine = seed.z * seed.z * (0.56 + 0.38 * swim.y + 0.42 * energy);
        return shine * (exp2(-d2) + 0.09 * exp2(-d2 * 0.08));
    }

    // The waterline compresses horizontally oriented waves at grazing incidence.
    // Offset the colour channels across each fold for thin iridescent highlights.
    float3 reflection(float2 p, float t, float3 ice, float3 pearl, float pixel) {
        float2 q = p * float2(14, 155);
        float2 curl = sin(q * float2(-2.8, 0.71) + 0.32 * t);
        q += 0.18 * sin(1.1 * q.yx + 1.15 * curl - 0.3 * t);
        q.y += 2.4 * sin(q.x + 0.42 * t) + 0.66 * sin(q.x * 2.09 - 0.65 * t);
        float2 swell = sin(q.yx * float2(0.65, 3.75) + 0.64 * t);
        float2 b = q + 0.34 * sin(q.yx * 1.4 - t * 0.5) + 0.31 * swell;
        float field = sin(b.y + 0.53 * t) + 0.77 * sin(2.66 * b.x + b.y * 0.63 - 0.49 * t)
                    + 0.16 * sin(6.8 * b.x + 2.2 * b.y + t);
        field += 0.088 * sin(b.y * 3.8 + 14.2 * b.x + t);
        float hue = 0.5 + 0.5 * sin(3.9 * b.x - b.y * 0.4);
        float3 shine = mix(ice, pearl, hue * 0.64) + float3(0.18, 0.19, 0.17);
        float intensity = saturate(0.43 + 0.48 * sin(3.51 * b.x - 0.53 * t + 0.56 * b.y)
                                      + 0.39 * cos(0.47 * b.y - 2 * b.x + 0.6 * t));
        float3 dispersion = field + float3(0.16, -0.08, 0.02);
        intensity *= 0.83 + 0.17 * sin(1.2 * b.y + b.x * 7.5);
        shine = mix(shine, pearl * float3(1.35, 0.74, 0.95), smoothstep(0.76, 1.0, hue));
        float bandwidth = max(0.14, pixel * 99.0);
        float3 sharp = (0.17 / bandwidth) / (1.0 + dispersion * dispersion / (bandwidth * bandwidth));
        float halo = 1.0 / (1.0 + 9 * field * field);
        return shine * ((1.3 * sharp + 0.59 * halo) * intensity * intensity + 0.04 * halo);
    }

    fragment half4 tideFragment(Vertex in [[stage_in]], constant Scene& scene [[buffer(0)]]) {
        float2 uv = in.uv;
        float aspect = scene.geometry.x;
        float t = scene.geometry.y;
        float2 scale = float2(aspect, 1);
        float2 pos = (uv - 0.5) * scale;
        float3 ice = scene.tint.rgb, pearl = scene.glint.rgb;
        float level = scene.audio.x, bass = scene.audio.y, treble = scene.audio.z;
        float pressure = scene.controls.x, light = scene.controls.y, wave = scene.controls.z;
        float freedom = 1.0 - scene.controls.w;

        // A weak current bends each ring. The radial slope moves the rays and
        // suspended particles together; the crest scatters a little extra light.
        float2 current = sin(pos.yx * 17.0 + 0.47 * t + cos(11.0 * pos + 0.39 * t));
        float2 water = pos + 0.003 * current;
        float halo = 0.0, crest = 0.0;
        for (uint i=0; i<uint(scene.geometry.z); ++i) {
            float4 finger = scene.fingers[i];
            float2 delta = water - (finger.xy - 0.5) * scale;
            float r2 = dot(delta, delta);
            if (r2 > 0.25) continue;
            float r = sqrt(r2 + 0.00001);
            float age = finger.w;
            float phase = r - age * 0.31;
            float ripple = cos(phase * 114.0) * exp2(-phase * phase * 280.0 - age * 2.6);
            float pulse = sqrt(saturate(finger.z));
            float falloff = exp2(-r2 * 48.0);
            float tremor = sin(117.0 * r - 3.2 * t + current.y) * falloff;
            float slope = freedom * pulse * (ripple + 0.19 * tremor);
            water += delta * slope * 0.031;
            halo += pulse * falloff;
            crest += max(0.0, slope) * (0.56 + 0.44 * current.x);
        }

        halo = 2.0 * halo / (1.65 + halo);
        float y = water.y + 0.5;
        float2 p = water;
        float2 eddy = sin(p.yx * 9.0 + float2(0.41, -0.27) * t + current * 0.36);
        // Focused light from above. Each depth intersects a different patch
        // of the surface, with high frequencies attenuated at depth.
        float ray = (p.x - 0.034 + 0.026 * sin(0.14 * t)) / (0.39 + y * 1.12);
        float refracted = ray + 0.027 * sin(16.0 * ray + 0.28 * t) + 0.0033 * eddy.y;
        float broad = surface(11.0 * ray + 44.0 - t * 0.07);
        float laces = surface(42.0 * refracted + 182.0 + t * 0.22);
        float fine = surface(126.0 * refracted + 93.0 - 0.34 * t);
        float rays = (0.35 + 0.65 * broad) * (0.33 + 0.47 * laces + 0.20 * fine);
        float shaft = exp2(-y * 3.3 - ray * ray * 4.7) * rays * rays;
        float glow = exp2(-y * 4.7 - 28.0 * (p.x - 0.036) * (p.x - 0.036));

        // Two crossing wave trains squeeze refracted light into shifting folds.
        float2 w = p * float2(18.0, 28.0) + eddy * 1.6 + current * 0.68;
        float2 cell = sin(w + float2(-0.18, 0.32) * t + sin(w.yx * 0.57 + 0.27 * t));
        float fold = cell.x + cell.y * 0.82;
        float caustic = 1.0 / (1.0 + 63.0 * fold * fold);
        float edge = smoothstep(0.11, 0.55, abs(uv.x - 0.5)) * sin(3.14159 * uv.y);
        float pool = edge * edge * (0.31 + 0.25 * eddy.x) + 0.26 * halo;
        float particles = 0.79 * dust(water + 0.27, 54.0, t, level, scene.geometry.w) * (glow + 0.19)
                        + dust(p, 22.0, t, treble, scene.geometry.w)
                        + 0.67 * dust(water, 12.0, t, level, scene.geometry.w);

        // A sparse layer of near-field plankton with a refracting rim.
        float2 near = 8.0 * water + float2(0, 0.21 * t);
        float3 spore = randomCell(floor(near));
        float2 d = fract(near) - 0.2 - 0.6 * spore.xy - 0.045 * current;
        float r = length(d) * 29.0;
        float rim = exp2(-20.0 * (r - 1.0) * (r - 1.0));
        float2 g = d + float2(0.009, 0.018);
        float glint = exp2(-6500.0 * dot(g,g));
        float glisten = smoothstep(0.81, 1.0, spore.z) * (0.8 + wave + treble * 0.58) *
                        (1.0 - smoothstep(0.39, 0.72, uv.y));

        float lit = 0.58 + 0.84 * light + 0.4 * wave;
        float3 color = float3(0.006, 0.014, 0.032);
        color += ice * (lit * (0.21 * glow + 0.71 * shaft) + 0.033 * edge);
        color += mix(ice, pearl, 0.54 + 0.42 * cell.x) * pool *
                 (0.07 + 0.10 * bass + caustic * (0.088 + 0.15 * treble + 0.22 * wave));
        color += pearl * ((0.095 + 0.055 * bass + 0.07 * pressure) * halo + 0.18 * crest);
        color += mix(ice, float3(1), 0.28) * particles * (1.17 + 0.53 * edge + 0.45 * scene.audio.w);
        color += glisten * (ice * (rim * 0.48 + 0.13 * exp2(-r*r * 0.4)) + glint);
        color *= 0.74 + 0.26 * smoothstep(0.0, 0.14, min(0.035 + uv.y, 1.0 - uv.y));
        if (uv.y < 0.16 || uv.y > 0.56) {
            float top = 1.53 * exp2(-uv.y * uv.y * 530.0 - 67.0 * (p.x - 0.04) * (p.x - 0.04));
            float base = exp2(-180.0 * (uv.y - 0.775) * (uv.y - 0.775));
            float2 q = p * float2(1.0, 1.0 - 0.24 * smoothstep(1.0, 2.0, aspect));
            float3 caustics = reflection(q + float2(0.2,0.0), t, ice, pearl, scene.geometry.w)
                            + 0.53 * reflection(q * float2(-1.45, 1.23), t * 0.52, ice, pearl, scene.geometry.w);
            caustics += 0.07 * ice;
            // Bank warms one edge and cools the other. No positional offsets.
            float bank = (scene.motion.y - 0.5) * (uv.x - 0.5);
            float lift = (scene.motion.x - 0.5) * 0.044 + scene.motion.z * 0.025;
            float3 reflectionLight = float3(0.24 + 0.13 * bass + 0.18 * wave)
                                   + freedom * (lift + bank * float3(0.18, 0.04, -0.12));
            color += caustics * lit * (top + base * reflectionLight);
        }
        color += (randomCell(in.position.xy).x - 0.5) * (1.0 / 255.0);
        return half4(half3(color), 1.0h);
    }
    """
}
