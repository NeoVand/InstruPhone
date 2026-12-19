import Foundation
import Network

/// Give WebKit a loopback origin for AudioWorklet, module workers and camera access.
/// Only the bundled instrument is served, with no dependency on the Mac or Wi-Fi.
final class AssetServer {
    private let queue = DispatchQueue(label: "InstruPhone.assets")
    private var listener: NWListener?
    private var onStart: ((Result<URL, Error>) -> Void)?

    func start(_ completion: @escaping (Result<URL, Error>) -> Void) {
        queue.async {
            self.listener?.cancel()
            self.onStart = completion
            do {
                let parameters = NWParameters.tcp
                parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
                let listener = try NWListener(using: parameters)
                self.listener = listener
                listener.stateUpdateHandler = { [weak self, weak listener] state in
                    guard let self, let listener, self.listener === listener else { return }
                    switch state {
                    case .ready:
                        guard let port = listener.port,
                              let url = URL(string: "http://127.0.0.1:\(port.rawValue)/") else {
                            return self.finish(.failure(URLError(.badURL)))
                        }
                        self.finish(.success(url))
                    case .failed(let error):
                        self.finish(.failure(error))
                    default:
                        break
                    }
                }
                listener.newConnectionHandler = { [weak listener, queue = self.queue] connection in
                    guard let port = listener?.port else { return connection.cancel() }
                    connection.start(queue: queue)
                    queue.asyncAfter(deadline: .now() + 10) { [weak connection] in connection?.cancel() }
                    Self.receive(connection, host: "127.0.0.1:\(port.rawValue)")
                }
                listener.start(queue: self.queue)
            } catch {
                self.finish(.failure(error))
            }
        }
    }

    private func finish(_ result: Result<URL, Error>) {
        guard let completion = onStart else { return }
        onStart = nil
        DispatchQueue.main.async { completion(result) }
    }

    func stop() {
        queue.async {
            self.onStart = nil
            self.listener?.cancel()
            self.listener = nil
        }
    }

    // One bounded GET per connection. A request header can span TCP packets.
    private static func receive(_ connection: NWConnection, host: String, prefix: Data = Data()) {
        let limit = 16 * 1024
        connection.receive(minimumIncompleteLength: 1, maximumLength: limit - prefix.count) {
            chunk, _, ended, error in
            guard let chunk, error == nil else { return connection.cancel() }
            let data = prefix + chunk
            guard let end = data.range(of: Data("\r\n\r\n".utf8)) else {
                guard !ended, data.count < limit else { return connection.cancel() }
                return receive(connection, host: host, prefix: data)
            }
            let request = String(decoding: data[..<end.lowerBound], as: UTF8.self)
            let response = response(to: request, host: host)
            connection.send(content: response, contentContext: .finalMessage,
                            completion: .contentProcessed { _ in connection.cancel() })
        }
    }

    private static let types = [
        "html": "text/html; charset=utf-8", "css": "text/css", "js": "text/javascript",
        "ttf": "font/ttf", "webmanifest": "application/manifest+json", "svg": "image/svg+xml",
        "pcm": "application/octet-stream", "png": "image/png", "txt": "text/plain"
    ]

    private static func response(to request: String, host: String) -> Data {
        let missing = Data("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n".utf8)
        let lines = request.components(separatedBy: "\r\n")
        let parts = lines[0].split(separator: " ")
        guard parts.count == 3, parts[0] == "GET" else { return missing }
        var validHost = false
        for line in lines.dropFirst() {
            let pair = line.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            guard pair.count == 2 else { return missing }
            let value = pair[1].trimmingCharacters(in: .whitespaces)
            switch pair[0].lowercased() {
            case "host":
                guard !validHost, value == host else { return missing }
                validHost = true
            case "origin":
                guard value == "http://\(host)" else { return missing }
            default:
                break
            }
        }

        // Mirror server.js, using folder references copied by Xcode.
        let path = parts[1] == "/" ? "/index.html" : String(parts[1])
        guard validHost, !path.contains(".."),
              path.range(of: #"^/[a-zA-Z0-9._/-]+$"#, options: .regularExpression) != nil,
              let root = Bundle.main.resourceURL else { return missing }
        let file = path == "/index.html" || path.hasPrefix("/src/") ? String(path.dropFirst()) : "public" + path
        let url = root.appendingPathComponent(file)
        guard let type = types[url.pathExtension], let body = try? Data(contentsOf: url) else { return missing }
        let headers = [
            "HTTP/1.1 200 OK", "Content-Type: \(type)", "Content-Length: \(body.count)",
            "Cache-Control: no-store", "X-Content-Type-Options: nosniff",
            "Cross-Origin-Resource-Policy: same-origin", "X-Frame-Options: DENY", "Connection: close"
        ]
        return Data((headers.joined(separator: "\r\n") + "\r\n\r\n").utf8) + body
    }
}
