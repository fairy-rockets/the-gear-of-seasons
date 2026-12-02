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

/** path(クエリと # を除いたもの)のルート。SPA で開けないパス(/entity/... など)なら null。 */
export function routeOf(path: string): Route | null {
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
