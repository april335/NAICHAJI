// 静态文件服务器（零依赖）· 手机真机访问：与本机连同一 WiFi，用局域网地址打开
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const root = __dirname;
const PORT = process.env.PORT || 8412;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'
};
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(root, p);
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    // 禁止缓存：本地开发期改了 CSS/JS 刷新即可看到，避免浏览器启发式缓存喂旧文件
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    res.end(data);
  });
}).listen(PORT, () => {
  console.log(`本机访问:  http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach(name => {
    nets[name].forEach(n => {
      if (n.family === 'IPv4' && !n.internal) {
        console.log(`手机访问:  http://${n.address}:${PORT}   （${name}，需同一 WiFi）`);
      }
    });
  });
});
