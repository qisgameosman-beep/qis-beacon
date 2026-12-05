/**
 * 信标与安装包的边缘入口。
 *
 * 安装包走 R2：Workers 静态资产单文件上限 25 MiB，而包体 2026-11-24 已到 25.04 MiB
 * 并且只会继续涨 —— 菲站 v1.19.11 就因此上不去，这条线路当天没有新包可下。
 * R2 没有单文件限制，Worker 挡在前面，端上信标里的 URL 一个字都不用改。
 * 其余路径仍走静态资产，顺带让资产清单只剩几 KB（历史上三次 APK 清单损坏都出在这里）。
 *
 * 不做 Cache API：workers.dev 子域名不走 CDN 缓存，caches.default 存了也永不命中。
 * R2 读取在免费额度内（每月千万次 Class B），直接回源。
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.endsWith('.apk')) return env.ASSETS.fetch(request);

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    // 只在真的带了 Range 时才传 range：R2 只要收到 headers 就会带回一个 range 对象，
    // 照它判断会给普通下载也回 206（没请求分段却回 206，部分下载器会当成异常）
    const ranged = request.headers.has('range');
    const obj = await env.APK.get(url.pathname.slice(1), ranged ? { range: request.headers } : undefined);
    if (!obj) return new Response('Not Found', { status: 404 });

    const h = new Headers();
    obj.writeHttpMetadata(h);
    h.set('etag', obj.httpEtag);
    h.set('content-type', 'application/vnd.android.package-archive');
    h.set('cache-control', 'public, max-age=31536000, immutable');
    h.set('accept-ranges', 'bytes');   // 弱网下大包断了能续传，别让会员从头下

    let status = 200;
    if (ranged && obj.range && 'offset' in obj.range) {
      const start = obj.range.offset ?? 0;
      const end = start + (obj.range.length ?? obj.size - start) - 1;
      h.set('content-range', `bytes ${start}-${end}/${obj.size}`);
      status = 206;
    }
    return new Response(request.method === 'HEAD' ? null : obj.body, { status, headers: h });
  },
};
