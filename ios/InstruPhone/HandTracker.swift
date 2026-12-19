import Vision
import WebKit

/// Camera is opened by the existing opt-in WebKit control. Analyze just one
/// small frame at a time and return geometry only. Never retain the images.
final class HandTracker: NSObject, WKScriptMessageHandlerWithReply {
    private let queue = DispatchQueue(label: "InstruPhone.pose", qos: .userInitiated)
    private var busy = false
    var home: URL?

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard !busy, let home, message.frameInfo.isMainFrame,
              message.webView?.url == home, message.webView?.cameraCaptureState == .active,
              let base64 = message.body as? String, base64.utf8.count < 250_000 else {
            return replyHandler(NSNull(), nil)
        }
        busy = true
        queue.async {
            let result = autoreleasepool { Self.pose(in: base64) }
            DispatchQueue.main.async {
                self.busy = false
                replyHandler(result ?? NSNull() as Any, nil)
            }
        }
    }

    private static func pose(in encoded: String) -> [Double]? {
        guard let data = Data(base64Encoded: encoded),
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let frame = CGImageSourceCreateImageAtIndex(source, 0, nil),
              max(frame.width, frame.height) <= 384 else { return nil }
        let request = VNDetectHumanHandPoseRequest()
        request.maximumHandCount = 1
        do {
            try VNImageRequestHandler(cgImage: frame).perform([request])
            guard let pose = request.results?.first else { return nil }
            let index = try pose.recognizedPoint(.indexTip)
            let thumb = try pose.recognizedPoint(.thumbTip)
            let knuckle = try pose.recognizedPoint(.middleMCP)
            let wrist = try pose.recognizedPoint(.wrist)
            guard min(index.confidence, thumb.confidence) > 0.38,
                  min(knuckle.confidence, wrist.confidence) > 0.24 else { return nil }
            func distance(_ a: VNRecognizedPoint, _ b: VNRecognizedPoint) -> Double {
                hypot((a.x - b.x) * Double(frame.width), (a.y - b.y) * Double(frame.height))
            }
            // Use the palm as a ruler so pinching works at different distances.
            let palm = distance(wrist, knuckle)
            guard palm > 12 else { return nil }
            return [1 - (index.x + thumb.x) / 2, 1 - (index.y + thumb.y) / 2,
                    distance(index, thumb) / palm]
        } catch {
            return nil
        }
    }
}
