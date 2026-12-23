import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildPublicArtifactList,
  DEFAULT_MAX_TOTAL_BYTES,
  formatSanitizedGateLog,
  resolveCityPublicBundleMaxBytes,
  sanitizeLogText,
  validateConfiguredPublicReleases,
  validatePublicOutputDirectory,
} from '../scripts/public-output-gate';

function validManifest(releaseId = 'taipei-001') {
  return {
    schemaVersion: 1,
    releaseId,
    layers: [
      {
        id: 'parks',
        dataUrl: `/data/${releaseId}/parks.geojson`,
        status: 'available',
        reason: null,
        usageNotice: '僅供環境概覽，勿作為買賣或建築決策依據。',
        coverage: {
          area: '臺北市',
          includedCategories: ['公園'],
          excludedCategories: ['私人土地'],
          notes: null,
        },
        importedAt: '2026-12-07T12:00:00+08:00',
        serviceType: 'static',
        sources: [
          {
            sourceName: '臺北市政府開放資料',
            sourceUrl: 'https://data.taipei/dataset/sample',
            licenseId: 'OGDL-Taiwan-1.0',
            licenseUrl: 'https://data.gov.tw/license',
            sourceUpdatedAt: '2026-12-01',
            sourceVersion: '2026-12-01',
          },
        ],
      },
    ],
  };
}

function validGeoJson() {
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [121.5654, 25.038] },
        properties: {
          id: 'park-01',
          name: '大安森林公園',
          category: '公園',
          district: '大安區',
        },
      },
    ],
  };
}

describe('公開資料輸出閘門（2.3）', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'thc-public-gate-'));
  });

  afterEach(async () => {
    await rm(tmpRoot, { recursive: true, force: true });
  });

  it('合格的公開成品目錄通過驗證', async () => {
    const publishDir = path.join(tmpRoot, 'publish');
    await mkdir(publishDir, { recursive: true });
    await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
    await writeFile(path.join(publishDir, 'parks.geojson'), JSON.stringify(validGeoJson()));

    const report = await validatePublicOutputDirectory(publishDir);
    expect(report.ok).toBe(true);
    expect(report.violationCodes).toEqual([]);
    expect(report.checkedFiles).toBe(2);
    expect(report.approvedFiles.sort()).toEqual(['manifest.json', 'parks.geojson']);
  });

  it('TC-13：price-points 接受 schools，出現里、鄰欄位時拒收', async () => {
    const publishDir = path.join(tmpRoot, 'publish');
    await mkdir(path.join(publishDir, 'price-points'), { recursive: true });
    await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
    const write = (extra: Record<string, unknown>) => writeFile(
      path.join(publishDir, 'price-points', 'daan.geojson'),
      JSON.stringify({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [121.55, 25.037] },
          properties: {
            id: 'abc1234567890def',
            schools: { year: 115, elementary: [{ name: '甲國小', kind: 'basic', needsConfirm: false }], junior: [] },
            ...extra,
          },
        }],
      }),
    );
    const fieldViolations = async () => (await validatePublicOutputDirectory(publishDir)).violations
      .filter((v) => v.code === 'forbidden-field-rejected').map((v) => v.field);

    await write({});
    expect(await fieldViolations()).toEqual([]);
    for (const field of ['village', 'lins', '村里', '里', '鄰']) {
      await write({ [field]: '1' });
      expect(await fieldViolations()).toEqual([field]);
    }
  });

  it('price-points 只接受合格的 committeeName，清冊地址、人名、電話欄位拒收', async () => {
    const publishDir = path.join(tmpRoot, 'publish');
    await mkdir(path.join(publishDir, 'price-points'), { recursive: true });
    await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
    const codes = async (properties: Record<string, unknown>) => {
      await writeFile(path.join(publishDir, 'price-points', 'daan.geojson'), JSON.stringify({
        type: 'FeatureCollection',
        features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [121.55, 25.037] }, properties }],
      }));
      return (await validatePublicOutputDirectory(publishDir)).violations
        .filter((v) => v.file?.startsWith('price-points/') && v.code !== 'missing-license-rejected')
        .map((v) => v.code);
    };

    expect(await codes({ committeeName: '海屋大廈管理委員會' })).toEqual([]);
    for (const committeeName of ['王小明管理負責人', '中山路5號大廈管理委員會', '0912345678管委會', { name: 'x' }]) {
      expect(await codes({ committeeName })).toEqual(['sensitive-value-rejected']);
    }
    for (const field of ['committeeAddress', 'chairman', 'phone', '電話', '管委會設置地址']) {
      expect(await codes({ [field]: 'x' })).toEqual(['forbidden-field-rejected']);
    }
  });

  it('自然災害分級圖層欄位（risk／type／year／kind）通過驗證', async () => {
    const publishDir = path.join(tmpRoot, 'publish');
    await mkdir(publishDir, { recursive: true });
    await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
    const featureCollection = (properties: Record<string, unknown>) => ({
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [[[121.5, 25.0], [121.6, 25.0], [121.6, 25.1], [121.5, 25.1], [121.5, 25.0]]] },
        properties,
      }],
    });
    // 與 scripts/convert-hazard-layers.ts 實際產出同形：皆為分級／版本詮釋資料，無門牌或個人資訊
    await writeFile(path.join(publishDir, 'hazard-debrisflow.geojson'), JSON.stringify(featureCollection({ risk: 'high' })));
    await writeFile(path.join(publishDir, 'hazard-fault.geojson'), JSON.stringify(featureCollection({ name: '車籠埔斷層', type: '第一類活動斷層' })));
    await writeFile(path.join(publishDir, 'hazard-liquefaction.geojson'), JSON.stringify(featureCollection({ level: 'high', year: '2026' })));
    await writeFile(path.join(publishDir, 'hazard-sensitive.geojson'), JSON.stringify(featureCollection({ kind: 'landslide-sensitive' })));

    const report = await validatePublicOutputDirectory(publishDir);
    expect(report.ok).toBe(true);
    expect(report.violationCodes).toEqual([]);
    expect(report.checkedFiles).toBe(5);
  });

  describe('原始路徑與路徑逃逸拒收', () => {
    it('指向 data/raw 路徑直接拒收', async () => {
      const rawDir = path.join(tmpRoot, 'data', 'raw', 'moi', 'v1');
      await mkdir(rawDir, { recursive: true });
      await writeFile(path.join(rawDir, 'manifest.json'), JSON.stringify(validManifest()));

      const report = await validatePublicOutputDirectory(rawDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('raw-path-rejected');
      expect(report.approvedFiles).toEqual([]);
    });

    it('含向上跳脫（..）路徑直接拒收', async () => {
      const report = await validatePublicOutputDirectory(`${tmpRoot}/publish/../raw`);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('path-traversal-rejected');
    });

    it('公開目錄內混入 raw 子目錄或非白名單原始 CSV 檔案即拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish');
      await mkdir(path.join(publishDir, 'raw'), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
      await writeFile(path.join(publishDir, 'raw', 'source.csv'), 'id,address\n1,test');
      await writeFile(path.join(publishDir, 'dump.csv'), 'raw,data');

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('raw-path-rejected');
      expect(report.violationCodes).toContain('disallowed-filename-rejected');
    });
  });

  describe('超大封裝與未知容器拒收', () => {
    it('單檔達到或超過門檻時拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish');
      await mkdir(publishDir, { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
      await writeFile(path.join(publishDir, 'parks.geojson'), JSON.stringify(validGeoJson()));

      const report = await validatePublicOutputDirectory(publishDir, { maxFileBytes: 100 });
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('oversized-package-rejected');
    });

    it('高壓縮比 gzip 封裝（解包超過預算）偽裝為公開 JSON 時拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish');
      await mkdir(publishDir, { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
      // 壓縮後極小，但解包後遠超測試設定的 4096 bytes 預算
      const bomb = gzipSync(Buffer.alloc(128 * 1024, 0x41));
      await writeFile(path.join(publishDir, 'parks.geojson'), bomb);

      const report = await validatePublicOutputDirectory(publishDir, { maxUncompressedBytes: 4096 });
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('oversized-package-rejected');
    });

    it('ZIP 等未知容器偽裝成公開檔時拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish');
      await mkdir(publishDir, { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
      const fakeZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
      await writeFile(path.join(publishDir, 'parks.geojson'), fakeZip);

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('unknown-container-rejected');
    });
  });

  describe('禁用欄位、敏感內容拒收與日誌遮罩', () => {
    it('含憑證、原始地址、來源列識別碼、原始列與帶金鑰 URL 時拒收，且日誌輸出已完全遮罩', async () => {
      const publishDir = path.join(tmpRoot, 'publish');
      await mkdir(publishDir, { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));

      const secretToken = 'sk-live-secret987654321';
      const rawAddress = '臺北市信義區市府路1號3樓';
      const keyedUrl = 'https://maps.example.test/tiles?api_key=MY_SECRET_KEY_123';

      const badGeoJson = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [121.5654, 25.038] },
            properties: {
              id: 'park-01',
              raw_address: rawAddress,
              api_key: secretToken,
              source_row_id: 'ROW-99102',
              raw_row: 'raw-csv-line',
              name: `來源 ${keyedUrl} 位於 ${rawAddress}`,
            },
          },
        ],
      };
      await writeFile(path.join(publishDir, 'parks.geojson'), JSON.stringify(badGeoJson));

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('forbidden-field-rejected');
      expect(report.violationCodes).toContain('sensitive-value-rejected');

      const logOutput = formatSanitizedGateLog(report);
      expect(logOutput).not.toContain(secretToken);
      expect(logOutput).not.toContain(rawAddress);
      expect(logOutput).not.toContain('MY_SECRET_KEY_123');
      expect(logOutput).not.toContain('ROW-99102');
      expect(logOutput).not.toContain('raw-csv-line');
    });

    it('sanitizeLogText 會遮罩門牌地址、授權憑證與帶金鑰 URL', () => {
      const raw = [
        'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig',
        'url=https://user:pass@api.example.test/v1',
        'tile=https://api.example.test/data?token=topsecret99',
        'addr=新北市板橋區中山路一段161號5樓',
      ].join(' | ');
      const sanitized = sanitizeLogText(raw);
      expect(sanitized).not.toContain('eyJhbGciOiJIUzI1NiJ9');
      expect(sanitized).not.toContain('user:pass');
      expect(sanitized).not.toContain('topsecret99');
      expect(sanitized).not.toContain('中山路一段161號5樓');
      expect(sanitized).toContain('[REDACTED_SECRET]');
      expect(sanitized).toContain('[REDACTED_URL]');
      expect(sanitized).toContain('[REDACTED_QUERY]');
      expect(sanitized).toContain('[REDACTED_ADDRESS]');
    });
  });

  describe('缺授權證據拒收', () => {
    it('圖層缺少 licenseId 或 licenseUrl 時拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish');
      await mkdir(publishDir, { recursive: true });
      const manifest = validManifest();
      (manifest.layers[0].sources[0] as { licenseId: string | null }).licenseId = null;
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(manifest));
      await writeFile(path.join(publishDir, 'parks.geojson'), JSON.stringify(validGeoJson()));

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('missing-license-rejected');
    });

    it('圖層有 dataUrl 但 sources 為空陣列時拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish');
      await mkdir(publishDir, { recursive: true });
      const manifest = validManifest();
      manifest.layers[0].sources = [];
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(manifest));

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('missing-license-rejected');
    });

    it('缺少 manifest.json 時拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish');
      await mkdir(publishDir, { recursive: true });
      await writeFile(path.join(publishDir, 'parks.geojson'), JSON.stringify(validGeoJson()));

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('missing-manifest-rejected');
    });
  });

  describe('公開 Actions artifact 清單隔離', () => {
    it('只保留去識別報告檔，排除 data/raw、data/cache 與未核可檔案', () => {
      const result = buildPublicArtifactList([
        'reports/public-output-report.json',
        'reports/asset-limits-report.json',
        'data/raw/moi/202612/transactions.csv',
        'data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles',
        'dist/data/taipei-001/parks.geojson',
        '.env.local',
      ]);

      expect(result.ok).toBe(false);
      expect(result.artifacts).toEqual([
        'reports/public-output-report.json',
        'reports/asset-limits-report.json',
      ]);
      expect(result.rejected).toEqual([
        'data/raw/moi/202612/transactions.csv',
        'data/cache/scaffold-and-cicd-1.2/taipei-20261206-z15.pmtiles',
        'dist/data/taipei-001/parks.geojson',
        '.env.local',
      ]);

      const cleanOnly = buildPublicArtifactList([
        'reports/public-output-report.json',
        'reports/asset-limits-report.json',
      ]);
      expect(cleanOnly.ok).toBe(true);
      expect(cleanOnly.rejected).toEqual([]);
    });
  });

  describe('search/ 官方門牌搜尋索引窄範圍例外（3.4）', () => {
    function manifestWithAddressSearch(withSourceVersion = true) {
      const m = validManifest();
      m.layers.push({
        id: 'address-search',
        dataUrl: '/data/taipei-001/search/roads.json',
        status: 'available',
        reason: null,
        usageNotice: '門牌位置僅供定位參考，實際以主管機關資料為準。',
        coverage: { area: '臺北市', includedCategories: ['門牌點'], excludedCategories: ['交易資料'], notes: null },
        importedAt: '2026-12-07T12:00:00+08:00',
        serviceType: 'static',
        sources: [{
          sourceName: '臺北市民政局 臺北市門牌位置數值資料',
          sourceUrl: 'https://data.gov.tw/dataset/155472',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2026-12-02',
          sourceVersion: withSourceVersion ? '20261202' : (null as unknown as string),
        }],
      });
      return m;
    }

    it('具完整授權證據的 search/ 門牌索引檔案通過閘門', async () => {
      const publishDir = path.join(tmpRoot, 'publish-search-ok');
      await mkdir(path.join(publishDir, 'search', 'shards'), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(manifestWithAddressSearch(true)));
      await writeFile(path.join(publishDir, 'search', 'roads.json'), JSON.stringify({
        version: '20261202',
        roads: [{ id: 'r0001', d: '信義區', r: '市府路', k: '市府路', s: 's00', lng: 121.563784, lat: 25.037523, n: 1 }],
      }));
      await writeFile(path.join(publishDir, 'search', 'shards', 's00.json'), JSON.stringify({
        r0001: [['1號', 121.563784, 25.037523]],
      }));

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(true);
      expect(report.violationCodes).toEqual([]);
    });

    it('缺少 address-search 授權或 sourceVersion 時拒收 search/ 門牌索引', async () => {
      const publishDir = path.join(tmpRoot, 'publish-search-no-license');
      await mkdir(path.join(publishDir, 'search'), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(manifestWithAddressSearch(false)));
      await writeFile(path.join(publishDir, 'search', 'roads.json'), JSON.stringify({ version: '20261202', roads: [] }));

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('missing-license-rejected');
    });

    it('search/ 門牌索引夾帶交易價格、交易編號或憑證欄位仍被拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish-search-bad-fields');
      await mkdir(path.join(publishDir, 'search'), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(manifestWithAddressSearch(true)));
      await writeFile(path.join(publishDir, 'search', 'roads.json'), JSON.stringify({
        version: '20261202',
        total_price: 30000000,
        serial_number: 'RP-12345',
      }));

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('forbidden-field-rejected');
    });
  });

  describe('local-only/ 本機專用輸出管制（第四批 3.2）', () => {
    function manifestWithLocalPricePoints() {
      const m = validManifest();
      m.layers.push({
        id: 'price-points',
        dataUrl: '/data/taipei-001/local-only/price-points/index.json',
        status: 'available',
        reason: null,
        usageNotice: '本機驗證版：含逐筆成交與門牌，僅供本機開發；公開前須確認內政部實價登錄再散布條款。',
        coverage: { area: '臺北市', includedCategories: ['逐棟成交'], excludedCategories: ['預售屋'], notes: null },
        importedAt: '2026-12-07T12:00:00+08:00',
        serviceType: 'static',
        sources: [{
          sourceName: '內政部不動產交易實價查詢服務網',
          sourceUrl: 'https://plvr.land.moi.gov.tw/DownloadOpenData',
          licenseId: 'OGDL-Taiwan-1.0',
          licenseUrl: 'https://data.gov.tw/license',
          sourceUpdatedAt: '2026-12-07',
          sourceVersion: '114S4-115S3',
        }],
      });
      return m;
    }

    it('預設嚴格模式遇到 local-only/ 目錄或 manifest 路徑即回報 LOCAL_ONLY_PRESENT 並拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish-local-only-default');
      await mkdir(path.join(publishDir, 'local-only', 'price-points'), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(manifestWithLocalPricePoints()));
      await writeFile(
        path.join(publishDir, 'local-only', 'price-points', 'daan.geojson'),
        JSON.stringify({
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [121.55, 25.037] },
            properties: {
              id: 'abc1234567890def',
              address: '臺北市大安區仁愛路四段12號',
              district: '大安區',
              count: 1,
              latest: { date: '2026-05-01', unitPriceWan: 100, totalPriceWan: 3000 },
              transactions: [{ date: '2026-05-01', floor: '5', totalFloors: 12, unitPriceWan: 100, totalPriceWan: 3000, special: false }],
            },
          }],
        }),
      );

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('LOCAL_ONLY_PRESENT');
    });

    it('加上 allowLocalOnly: true 時允許合法的 local-only/price-points 檔案通過', async () => {
      const publishDir = path.join(tmpRoot, 'publish-local-only-allowed');
      await mkdir(path.join(publishDir, 'local-only', 'price-points'), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(manifestWithLocalPricePoints()));
      await writeFile(
        path.join(publishDir, 'local-only', 'price-points', 'index.json'),
        JSON.stringify({ version: '1', totalBuildings: 1, districts: [] }),
      );
      await writeFile(
        path.join(publishDir, 'local-only', 'price-points', 'daan.geojson'),
        JSON.stringify({
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [121.55, 25.037] },
            properties: {
              id: 'abc1234567890def',
              address: '臺北市大安區仁愛路四段12號',
              district: '大安區',
              count: 1,
              latest: { date: '2026-05-01', unitPriceWan: 100, totalPriceWan: 3000 },
              transactions: [{ date: '2026-05-01', floor: '5', totalFloors: 12, unitPriceWan: 100, totalPriceWan: 3000, special: false }],
            },
          }],
        }),
      );

      const report = await validatePublicOutputDirectory(publishDir, { allowLocalOnly: true });
      expect(report.ok).toBe(true);
      expect(report.violationCodes).toEqual([]);
    });

    it('即使 allowLocalOnly: true，local-only/ 內含交易編號、移轉編號、備註原文或憑證仍拒收', async () => {
      const publishDir = path.join(tmpRoot, 'publish-local-only-bad');
      await mkdir(path.join(publishDir, 'local-only', 'price-points'), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(manifestWithLocalPricePoints()));
      await writeFile(
        path.join(publishDir, 'local-only', 'price-points', 'daan.geojson'),
        JSON.stringify({
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [121.55, 25.037] },
            properties: {
              id: 'abc1234567890def',
              address: '臺北市大安區仁愛路四段12號',
              編號: 'RPVNML999',
              移轉編號: 'TR-999',
              serial_number: 'SN-1',
              transactions: [{ date: '2026-05-01', 備註: '不應輸出的原始備註' }],
            },
          }],
        }),
      );

      const report = await validatePublicOutputDirectory(publishDir, { allowLocalOnly: true });
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('forbidden-field-rejected');
    });
  });

  describe('poi/ 公開生活機能與嫌惡設施點位（第五批 A 3.3）', () => {
    it('純公開設施點位（僅名稱、子類別、圖示鍵、來源、更新日期）於預設嚴格模式直接通過', async () => {
      const publishDir = path.join(tmpRoot, 'publish-poi-ok');
      await mkdir(path.join(publishDir, 'poi'), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
      await writeFile(
        path.join(publishDir, 'poi', 'mrt-exits.geojson'),
        JSON.stringify({
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [121.516246, 25.046755] },
            properties: {
              id: 'a1b2c3d4e5f601',
              name: '台北車站M5',
              subcategory: '捷運無障礙出口',
              iconKey: 'mrt-accessible',
              source: '臺北大眾捷運股份有限公司（資料集 128428）',
              updatedAt: '2026-12-07',
            },
          }],
        }),
      );

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(true);
      expect(report.violationCodes).toEqual([]);
    });

    it.each(['address', 'phone', '電話', '住址', 'avgPricePerPing'])('poi/ 逐一拒收額外欄位 %s', async (field) => {
      const publishDir = path.join(tmpRoot, 'publish-poi-bad');
      await mkdir(path.join(publishDir, 'poi'), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
      await writeFile(
        path.join(publishDir, 'poi', 'bad-poi.geojson'),
        JSON.stringify({
          type: 'FeatureCollection',
          features: [{
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [121.55, 25.04] },
            properties: {
              id: 'bad-01',
              name: '測試站',
              subcategory: '加油站',
              [field]: '測試值',
            },
          }],
        }),
      );

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violationCodes).toContain('forbidden-field-rejected');
      expect(report.violations).toContainEqual(expect.objectContaining({
        code: 'forbidden-field-rejected',
        file: 'poi/bad-poi.geojson',
        field,
      }));
    });

    it.each(['standalone.geojson', 'poi/standalone.json', 'poi/nested/standalone.geojson'])('POI 專用欄位不放行至 %s', async (filename) => {
      const geoJson = validGeoJson();
      const publishDir = path.join(tmpRoot, 'publish-poi-scope');
      await mkdir(path.dirname(path.join(publishDir, filename)), { recursive: true });
      await writeFile(path.join(publishDir, 'manifest.json'), JSON.stringify(validManifest()));
      Object.assign(geoJson.features[0].properties, { iconKey: 'park' });
      await writeFile(path.join(publishDir, filename), JSON.stringify(geoJson));

      const report = await validatePublicOutputDirectory(publishDir);
      expect(report.ok).toBe(false);
      expect(report.violations).toContainEqual(expect.objectContaining({
        code: 'forbidden-field-rejected',
        file: filename,
        field: 'iconKey',
      }));
    });
  });

  describe('多城市公開閘門與每城市獨立額度', () => {
    it('未設定獨立額度時的 fallback 預設上限維持 100 MiB', () => {
      expect(DEFAULT_MAX_TOTAL_BYTES).toBe(100 * 1024 * 1024);
    });

    it('依 release.json 讀取每城市獨立額度，未設定時 fallback 100 MiB，超限時指明超限城市', async () => {
      const distDir = path.join(tmpRoot, 'dist');
      const taipeiDir = path.join(distDir, 'data', 'taipei-20261206');
      const ntpcDir = path.join(distDir, 'data', 'newtaipei-20261206');
      await mkdir(taipeiDir, { recursive: true });
      await mkdir(ntpcDir, { recursive: true });

      await writeFile(path.join(taipeiDir, 'manifest.json'), JSON.stringify(validManifest('taipei-20261206')));
      await writeFile(path.join(taipeiDir, 'parks.geojson'), JSON.stringify(validGeoJson()));
      await writeFile(path.join(ntpcDir, 'manifest.json'), JSON.stringify(validManifest('newtaipei-20261206')));
      await writeFile(path.join(ntpcDir, 'parks.geojson'), JSON.stringify(validGeoJson()));

      const releaseConfigPath = path.join(tmpRoot, 'release.json');
      await writeFile(releaseConfigPath, JSON.stringify({
        releaseId: 'taipei-20261206',
        cities: [
          { id: 'taipei', releaseId: 'taipei-20261206', publicBundleMaxBytes: 100 * 1024 * 1024 },
          { id: 'newtaipei', releaseId: 'newtaipei-20261206', publicBundleMaxBytes: 160 * 1024 * 1024 },
          { id: 'taoyuan', releaseId: 'taoyuan-20261206' },
        ],
      }));

      expect(await resolveCityPublicBundleMaxBytes('taipei-20261206', releaseConfigPath)).toBe(100 * 1024 * 1024);
      expect(await resolveCityPublicBundleMaxBytes('newtaipei-20261206', releaseConfigPath)).toBe(160 * 1024 * 1024);
      expect(await resolveCityPublicBundleMaxBytes('taoyuan-20261206', releaseConfigPath)).toBe(DEFAULT_MAX_TOTAL_BYTES);

      const okReport = await validateConfiguredPublicReleases({ releaseConfigPath, outputRootDir: distDir });
      expect(okReport.ok).toBe(true);
      expect(okReport.checkedReleases).toEqual(['taipei-20261206', 'newtaipei-20261206']);
      expect(okReport.skippedReleases).toEqual(['taoyuan-20261206']);
      expect(okReport.checkedFiles).toBe(4);
      expect(okReport.cities.find((c) => c.releaseId === 'taipei-20261206')?.maxTotalBytes).toBe(100 * 1024 * 1024);
      expect(okReport.cities.find((c) => c.releaseId === 'newtaipei-20261206')?.maxTotalBytes).toBe(160 * 1024 * 1024);

      // 新北額度設低於實測時，應單獨標示 newtaipei 超限、臺北仍通過
      await writeFile(releaseConfigPath, JSON.stringify({
        releaseId: 'taipei-20261206',
        cities: [
          { id: 'taipei', releaseId: 'taipei-20261206', publicBundleMaxBytes: 100 * 1024 * 1024 },
          { id: 'newtaipei', releaseId: 'newtaipei-20261206', publicBundleMaxBytes: 100 },
        ],
      }));
      const quotaFail = await validateConfiguredPublicReleases({ releaseConfigPath, outputRootDir: distDir });
      expect(quotaFail.ok).toBe(false);
      expect(quotaFail.violationCodes).toContain('oversized-package-rejected');
      expect(quotaFail.cities.find((c) => c.releaseId === 'taipei-20261206')?.ok).toBe(true);
      const ntpcQuotaCity = quotaFail.cities.find((c) => c.releaseId === 'newtaipei-20261206');
      expect(ntpcQuotaCity?.ok).toBe(false);
      expect(ntpcQuotaCity?.violations[0]?.detail).toContain('newtaipei');

      // 恢復額度但新北混入違規欄位時，整體驗證應失敗
      await writeFile(releaseConfigPath, JSON.stringify({
        releaseId: 'taipei-20261206',
        cities: [
          { id: 'taipei', releaseId: 'taipei-20261206', publicBundleMaxBytes: 100 * 1024 * 1024 },
          { id: 'newtaipei', releaseId: 'newtaipei-20261206', publicBundleMaxBytes: 160 * 1024 * 1024 },
        ],
      }));
      await writeFile(path.join(ntpcDir, 'bad.geojson'), JSON.stringify({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [121.46, 25.01] },
          properties: { address: '新北市板橋區違規門牌' },
        }],
      }));
      const failReport = await validateConfiguredPublicReleases({ releaseConfigPath, outputRootDir: distDir });
      expect(failReport.ok).toBe(false);
      expect(failReport.violationCodes).toContain('forbidden-field-rejected');
      expect(failReport.cities.find((c) => c.releaseId === 'taipei-20261206')?.ok).toBe(true);
      expect(failReport.cities.find((c) => c.releaseId === 'newtaipei-20261206')?.ok).toBe(false);
    });
  });
});
