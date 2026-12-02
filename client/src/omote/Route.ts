/**
 * omote のパスのうち、SPA で開けるもの(World がレイヤを作れるもの)。
 * サーバがシェルを返すルート(server/src/Server.ts)と同じ形にすること。
 *
 * - gear: 歯車(/)
 * - static: 本文を bodyURL から取ってくるページ(about-us・pickup・shop)
 * - moment: moment(/YYYY/MM/DD/HH:mm:ss/)。本文は /moment/... から取る
 */
export type Route =
  | { kind: 'gear' }
  | { kind: 'static', path: string, bodyURL: string }
  | { kind: 'moment', path: string, bodyURL: string };

// static のページのパスと、その本文の URL。
const kStaticBodyURLs: ReadonlyMap<string, string> = new Map([
  ['/about-us/', '/static/about-us.html'],
  ['/pickup/', '/pickup/body'],
  ['/shop/', '/static/shop.html'],
]);

const kMomentPath = /^\/[0-9]{4}\/[0-9]{2}\/[0-9]{2}\/[0-9]{2}:[0-9]{2}:[0-9]{2}\/$/;

/**
 * path(location.pathname のように、クエリと # を除いたもの)の、%XX を戻した形。セグメントごとに戻す
 * (decodeURI は : の %3A を戻さない)。サーバ(find-my-way)も戻してからルートに合わせるので、
 * /2020/01/01/00%3A00%3A00/ も moment になる。戻せない形なら null。
 */
export function decodedPath(path: string): string | null {
  try {
    return path.split('/').map(decodeURIComponent).join('/');
  } catch {
    return null;
  }
}

/**
 * encodedPath(location.pathname のように、クエリと # を除き、%XX を戻していないもの)のルート。
 * SPA で開けないパス(/entity/... など)なら null。route の path は、%XX を戻した形にそろえる。
 */
export function routeOf(encodedPath: string): Route | null {
  const path = decodedPath(encodedPath);
  if (path === null) {
    return null;
  }
  if (path === '/') {
    return { kind: 'gear' };
  }
  const bodyURL = kStaticBodyURLs.get(path);
  if (bodyURL !== undefined) {
    return { kind: 'static', path, bodyURL };
  }
  if (kMomentPath.test(path)) {
    return { kind: 'moment', path, bodyURL: `/moment${path}` };
  }
  return null;
}
