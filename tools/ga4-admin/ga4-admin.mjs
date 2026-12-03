// GA4 のカスタム定義と拡張計測を Google Analytics Admin API で確かめ、入れる。
// run.sh から node のコンテナで動かす。使い方は README.md。
//   node ga4-admin.mjs check                          読むだけ
//   node ga4-admin.mjs definitions --apply            カスタム定義を登録し、読み戻す
//   node ga4-admin.mjs enhanced-measurement --apply   拡張計測を変え、読み戻す
import { readFile } from 'node:fs/promises';
import {
  compareDimensions,
  compareEnhancedMeasurement,
  compareMetrics,
  kEnhancedMeasurement,
  kMeasurementID,
} from './definitions.mjs';

const kAdminAPI = 'https://analyticsadmin.googleapis.com';
const kTokenEndpoint = 'https://oauth2.googleapis.com/token';
const kCredentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS ?? '/adc.json';

const kScope = 'https://www.googleapis.com/auth/analytics.edit';

// gcloud auth application-default login --impersonate-service-account が書いた資格情報から、
// サービス アカウントのアクセス トークンを得る。自分の refresh token でクラウドのトークンを得て、
// それでサービス アカウントの analytics.edit のトークンを作る(IAM Service Account Credentials API)。
// gcloud の既定の OAuth クライアントは analytics のスコープを拒むので、自分のトークンでは GA を叩かない。
async function authenticate() {
  const credentials = JSON.parse(await readFile(kCredentialsPath, 'utf8'));
  if (credentials.type !== 'impersonated_service_account') {
    throw new Error(`${kCredentialsPath} は impersonated_service_account ではない(${credentials.type})。run.sh login をやり直す`);
  }
  const source = credentials.source_credentials;
  const refreshed = await fetch(kTokenEndpoint, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: source.client_id,
      client_secret: source.client_secret,
      refresh_token: source.refresh_token,
    }),
  });
  if (!refreshed.ok) {
    throw new Error(`自分のアクセス トークンを得られない: ${refreshed.status} ${await refreshed.text()}`);
  }
  const { access_token: sourceToken } = await refreshed.json();
  const impersonated = await fetch(credentials.service_account_impersonation_url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${sourceToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: [kScope], delegates: credentials.delegates ?? [] }),
  });
  if (!impersonated.ok) {
    throw new Error(`サービス アカウントのアクセス トークンを得られない: ${impersonated.status} ${await impersonated.text()}`);
  }
  const { accessToken } = await impersonated.json();
  return accessToken;
}

// サービス アカウントのトークンでは、quota はサービス アカウントのプロジェクトに付く。
function client(accessToken) {
  async function request(method, path, body) {
    const res = await fetch(`${kAdminAPI}/${path}`, {
      method,
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    }
    return res.json();
  }
  // list 系のメソッドを、nextPageToken が無くなるまで読む。
  async function listAll(path, key) {
    const items = [];
    let pageToken = '';
    do {
      const query = new URLSearchParams({ pageSize: '200', ...(pageToken ? { pageToken } : {}) });
      const page = await request('GET', `${path}?${query}`);
      items.push(...(page[key] ?? []));
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return items;
  }
  return { request, listAll };
}

// 測定 ID からウェブ ストリームを探す。プロパティ ID はここで分かる。
async function findStream(api) {
  const summaries = await api.listAll('v1beta/accountSummaries', 'accountSummaries');
  const properties = summaries.flatMap((s) => (s.propertySummaries ?? []).map((p) => p.property));
  const found = [];
  for (const property of properties) {
    const streams = await api.listAll(`v1beta/${property}/dataStreams`, 'dataStreams');
    found.push(...streams.filter((s) => s.webStreamData?.measurementId === kMeasurementID));
  }
  if (found.length !== 1) {
    throw new Error(`測定 ID ${kMeasurementID} のストリームが ${found.length} 個見つかった(${properties.length} 個のプロパティを見た)`);
  }
  const stream = found[0];
  return { property: stream.name.split('/dataStreams/')[0], stream: stream.name };
}

async function readState(api, { property, stream }) {
  const dimensions = await api.listAll(`v1beta/${property}/customDimensions`, 'customDimensions');
  const metrics = await api.listAll(`v1beta/${property}/customMetrics`, 'customMetrics');
  // 拡張計測は v1alpha にしかない。
  const enhanced = await api.request('GET', `v1alpha/${stream}/enhancedMeasurementSettings`);
  return {
    dimensions: compareDimensions(dimensions),
    metrics: compareMetrics(metrics),
    enhanced,
    enhancedDiff: compareEnhancedMeasurement(enhanced),
  };
}

// 違いを表示し、直すべき違いがあれば true を返す。extra は報告するだけで、違いには数えない。
function report(state) {
  const { dimensions, metrics, enhanced, enhancedDiff } = state;
  for (const name of dimensions.missing) {
    console.log(`未登録    ディメンション ${name}`);
  }
  for (const d of dimensions.wrongScope) {
    console.log(`スコープ  ディメンション ${d.parameterName} が ${d.scope}(EVENT にするには画面でアーカイブして登録し直す)`);
  }
  for (const m of metrics.missing) {
    console.log(`未登録    指標 ${m.parameterName}(${m.measurementUnit})`);
  }
  for (const m of metrics.wrongUnit) {
    console.log(`単位      指標 ${m.parameterName} が ${m.measurementUnit}(${m.expected} にする)`);
  }
  for (const d of dimensions.extra) {
    console.log(`一覧に無い ディメンション ${d.parameterName}(${d.scope})`);
  }
  for (const m of metrics.extra) {
    console.log(`一覧に無い 指標 ${m.parameterName}(${m.measurementUnit})`);
  }
  for (const key of enhancedDiff) {
    console.log(`拡張計測  ${key} が ${enhanced[key]}(${kEnhancedMeasurement[key]} にする)`);
  }
  const definitionsDiffer = dimensions.missing.length + dimensions.wrongScope.length
    + metrics.missing.length + metrics.wrongUnit.length > 0;
  const enhancedDiffers = enhancedDiff.length > 0;
  if (!definitionsDiffer && !enhancedDiffers) {
    console.log('カスタム定義と拡張計測は一覧どおり。');
  }
  return { definitionsDiffer, enhancedDiffers };
}

async function applyDefinitions(api, { property }, state) {
  for (const parameterName of state.dimensions.missing) {
    await api.request('POST', `v1beta/${property}/customDimensions`, {
      parameterName, displayName: parameterName, scope: 'EVENT',
    });
    console.log(`登録した  ディメンション ${parameterName}`);
  }
  for (const { parameterName, measurementUnit } of state.metrics.missing) {
    await api.request('POST', `v1beta/${property}/customMetrics`, {
      parameterName, displayName: parameterName, measurementUnit, scope: 'EVENT',
    });
    console.log(`登録した  指標 ${parameterName}`);
  }
  for (const m of state.metrics.wrongUnit) {
    await api.request('PATCH', `v1beta/${m.name}?updateMask=measurement_unit`, { measurementUnit: m.expected });
    console.log(`直した    指標 ${m.parameterName} の単位を ${m.expected} に`);
  }
}

async function applyEnhancedMeasurement(api, { stream }) {
  // updateMask はフィールド名を snake case で書く。
  const updateMask = Object.keys(kEnhancedMeasurement)
    .map((key) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)).join(',');
  await api.request('PATCH', `v1alpha/${stream}/enhancedMeasurementSettings?updateMask=${updateMask}`, kEnhancedMeasurement);
  console.log(`変えた    拡張計測 ${updateMask}`);
}

async function main(args) {
  const [command = 'check', flag] = args;
  const apply = flag === '--apply';
  if (!['check', 'definitions', 'enhanced-measurement'].includes(command)
    || (command === 'check' ? flag !== undefined : !apply)) {
    console.error('使い方: check | definitions --apply | enhanced-measurement --apply');
    return 2;
  }
  const api = client(await authenticate());
  const target = await findStream(api);
  console.log(`プロパティ ${target.property}、ストリーム ${target.stream}(${kMeasurementID})`);

  let state = await readState(api, target);
  if (command === 'definitions') {
    await applyDefinitions(api, target, state);
  } else if (command === 'enhanced-measurement') {
    await applyEnhancedMeasurement(api, target);
  }
  if (apply) {
    console.log('-- 読み戻した結果 --');
    state = await readState(api, target);
  }
  const { definitionsDiffer, enhancedDiffers } = report(state);
  console.log('データフィルタは API に無いので、画面で確かめる(デベロッパー トラフィックは有効、内部トラフィックは無効)。');
  // --apply では、そのコマンドが扱うもの(直せないスコープ違いを含む)の違いだけを失敗に数える。
  // 拡張計測を変える時期は #120 の「反映の順番」に従うので、definitions --apply の後に違っていても失敗ではない。
  const failed = {
    'check': definitionsDiffer || enhancedDiffers,
    'definitions': definitionsDiffer,
    'enhanced-measurement': enhancedDiffers,
  }[command];
  return failed ? 1 : 0;
}

// 認証や API の失敗は 3 で終え、「違いがある」の 1 と分ける。
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 3;
}
