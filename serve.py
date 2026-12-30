# Сервер для игры без HTTP-кэша: браузер всегда переспрашивает свежие файлы.
# Запуск: python serve.py [порт]  (по умолчанию 8000)
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

class NoCache(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    srv = ThreadingHTTPServer(('127.0.0.1', port), NoCache)
    print(f'«Ластка» на http://127.0.0.1:{port}  (Ctrl+C — стоп)')
    srv.serve_forever()
