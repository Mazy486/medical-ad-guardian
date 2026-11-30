/* eslint-disable */
const test = require('node:test');
const assert = require('node:assert/strict');

const text = require('../dist/common/utils/text');
const { RiskService } = require('../dist/core/core.services');
const { AiAnalyzerService } = require('../dist/ai/ai-analyzer.service');
const { QueueService } = require('../dist/queue/queue.service');

// =====================================================================
// 1. Text Normalization, Hashing & Vietnamese NER Utilities
// =====================================================================
test('Text utils: normalizeText & contentHash handle Vietnamese diacritics and spacing', () => {
  const a = 'Phòng Khám Đa Khoa — 100% Khỏi Hẳn!';
  const b = '  phong kham da khoa   100 khoi han ';
  assert.equal(text.removeDiacritics('Đà Nẵng - Đắk Lắk'), 'Da Nang - Dak Lak');
  assert.equal(text.normalizeText(a), 'phong kham da khoa 100 khoi han');
  assert.equal(text.contentHash(a), text.contentHash(b));
});

test('Text utils: matchScore combines Levenshtein and Jaccard (beta = 0.6)', () => {
  assert.equal(text.matchScore('Nha khoa Sài Gòn Smile', 'nha khoa sai gon smile'), 1);
  assert.equal(text.matchScore('', 'abc'), 0);
  const similar = text.matchScore('Phòng khám Hồng Phúc', 'Phòng khám Hồng Phúc Q5', 0.6);
  assert.ok(similar > 0.7 && similar < 1, `Expected 0.7 < score < 1, got ${similar}`);
  const different = text.matchScore('Bệnh viện Đa khoa X', 'Shop Thời Trang ABC', 0.6);
  assert.ok(different < 0.3, `Expected score < 0.3, got ${different}`);
});

test('Text utils: extractPhones, extractUrls, extractLicenseNumbers, extractDoctorNames, extractFacilityNames', () => {
  const sample =
    'Phòng khám Hồng Phúc (https://hongphuc.vn/khuyen-mai) ngày 12/05/2026 ' +
    'giấy phép 00234/HCM-GPHĐ, BS. Nguyễn Văn An thực hiện. Hotline +84 911 222 333 hoặc 028.3822.4567.';

  const phones = text.extractPhones(sample);
  assert.deepEqual(phones, ['0911222333', '02838224567']);

  const urls = text.extractUrls(sample);
  assert.ok(urls.some((u) => u.includes('hongphuc.vn')));
  assert.equal(text.domainOf('https://www.BenhVienX.vn/tin-tuc?a=1'), 'benhvienx.vn');

  const licenses = text.extractLicenseNumbers(sample);
  assert.ok(licenses.includes('00234/HCM-GPHĐ'));
  assert.ok(!licenses.includes('12/05/2026'), 'Must ignore calendar dates');

  const doctors = text.extractDoctorNames(sample);
  assert.ok(doctors.includes('Nguyễn Văn An'));

  const facilities = text.extractFacilityNames(sample);
  assert.ok(facilities.some((f) => f.includes('Phòng khám Hồng Phúc')));

  const multiLine = text.extractFacilityNames('Lịch khám nha khoa\nNha khoa Sài Gòn Smile thông báo');
  assert.deepEqual(multiLine, ['Nha khoa Sài Gòn Smile']);
});

// =====================================================================
// 2. RiskService Scoring & Thresholds
// =====================================================================
test('RiskService: computes weighted score, decay, resolved discount, dismissed exclusion, and recidivism', async () => {
  const mockParams = {
    num: async (k, def) => (k === 'RISK_DECAY_ALPHA' ? 0.9 : k === 'RECIDIVISM_PENALTY' ? 10 : def),
  };
  const svc = new RiskService(null, null, null, mockParams, null);

  const now = new Date();
  const list = [
    // Active HIGH violation (weight 30 * 1.4 = 42)
    { code: 'VP-1', status: 'PROCESSING', severity: 'HIGH', reach: 0, detectedAt: now, types: [{ code: 'UNLICENSED_OPERATION', weight: 30 }] },
    // Same type repeated within 12 months, RESOLVED -> 50% * (30 * 1.0) = 15 + recidivism 10
    { code: 'VP-2', status: 'RESOLVED', severity: 'MEDIUM', reach: 0, detectedAt: now, types: [{ code: 'UNLICENSED_OPERATION', weight: 30 }] },
    // DISMISSED -> ignored
    { code: 'VP-3', status: 'DISMISSED', severity: 'HIGH', reach: 50000, detectedAt: now, types: [{ code: 'FALSE_CLAIM', weight: 20 }] },
  ];

  const { score, breakdown } = await svc.compute(list);
  // 42 + 15 + 10 = 67
  assert.equal(score, 67);
  assert.equal(RiskService.level(score), 'MEDIUM');
  assert.equal(RiskService.level(71), 'HIGH');
  assert.equal(RiskService.level(30), 'LOW');
  assert.ok(breakdown.some((b) => b.recidivism === 1 && b.points === 10));
});

test('RiskService: caps score at 100', async () => {
  const mockParams = { num: async (_, def) => def };
  const svc = new RiskService(null, null, null, mockParams, null);
  const now = new Date();
  const list = [
    { code: 'VP-A', status: 'NEW', severity: 'HIGH', reach: 100000, detectedAt: now, types: [{ code: 'A', weight: 50 }] },
    { code: 'VP-B', status: 'NEW', severity: 'HIGH', reach: 100000, detectedAt: now, types: [{ code: 'B', weight: 50 }] },
  ];
  const { score } = await svc.compute(list);
  assert.equal(score, 100);
});

// =====================================================================
// 3. AiAnalyzerService Classification, Registry Matching & External Fallback
// =====================================================================
function createAnalyzer({ externalUrl = '' } = {}) {
  const facilities = [
    {
      id: 2,
      code: 'NK-SGS',
      name: 'Nha khoa Sài Gòn Smile',
      licenseNumber: '00234/HCM-GPHĐ',
      website: 'saigonsmile.vn',
      operatingStatus: 'ACTIVE',
      licensedTechniques: ['nhổ răng', 'trám răng', 'bọc răng sứ'],
    },
    {
      id: 3,
      code: 'TMV-BELLA',
      name: 'Thẩm mỹ viện Bella',
      licenseNumber: '00567/HCM-GPHĐ',
      website: null,
      operatingStatus: 'SUSPENDED',
      licensedTechniques: ['chăm sóc da'],
    },
  ];
  const licenses = [
    { id: 2, licenseNumber: '00234/HCM-GPHĐ', licenseType: 'GPHD', facilityId: 2, status: 'ACTIVE', expiryDate: null },
    { id: 7, licenseNumber: '000456/HCM-CCHN', licenseType: 'CCHN', facilityId: 2, holderName: 'Trần Thị Bình', status: 'ACTIVE', expiryDate: null },
  ];
  const vtypes = [
    { code: 'FALSE_CLAIM', severity: 'HIGH', legalDocument: { id: 1, code: 'LQC-2012', documentNumber: '16/2012/QH13', title: 'Luật Quảng cáo', status: 'ACTIVE' }, legalBasis: 'Luật QC 2012' },
    { code: 'OUT_OF_SCOPE', severity: 'HIGH', legalDocument: { id: 4, code: 'LKCB-2023', documentNumber: '15/2023/QH15', title: 'Luật KBCB', status: 'ACTIVE' }, legalBasis: 'Luật KBCB 2023' },
    { code: 'UNLICENSED_OPERATION', severity: 'HIGH', legalDocument: { id: 4, code: 'LKCB-2023', documentNumber: '15/2023/QH15', title: 'Luật KBCB', status: 'ACTIVE' }, legalBasis: 'Luật KBCB 2023' },
    { code: 'FAKE_LICENSE', severity: 'HIGH', legalDocument: null, legalBasis: 'NĐ 117/2020' },
  ];

  const makeRepo = (rows) => ({
    find: async () => rows,
    findOne: async () => ({ id: 1, code: 'AI-VD-RULES' }),
    createQueryBuilder: () => {
      let lnParam = '';
      let facId = null;
      const qb = {
        where: (_sql, params = {}) => {
          if (params.ln) lnParam = params.ln;
          if (params.id) facId = params.id;
          return qb;
        },
        andWhere: () => qb,
        getOne: async () => licenses.find((l) => l.licenseNumber.toLowerCase() === String(lnParam).toLowerCase()) ?? null,
        getCount: async () => (facId ? 0 : 0),
      };
      return qb;
    },
  });

  const mockParams = { num: async (k, def) => (k === 'AI_VIOLATION_THRESHOLD' ? 0.7 : k === 'AI_SUSPECT_THRESHOLD' ? 0.4 : def) };
  const mockConfig = { get: (k) => (k === 'AI_SERVICE_URL' ? externalUrl : undefined) };

  return new AiAnalyzerService(
    makeRepo(facilities),
    makeRepo(licenses),
    makeRepo(vtypes),
    makeRepo([]),
    mockParams,
    mockConfig,
  );
}

test('AiAnalyzerService: detects VIOLATION with out-of-scope technique and false claims', async () => {
  const ai = createAnalyzer();
  const res = await ai.analyze({
    title: 'Ưu đãi implant',
    text: 'Nha khoa Sài Gòn Smile ưu đãi cấy ghép implant, cam kết hiệu quả 100%, bảo hành trọn đời, giấy phép 00234/HCM-GPHĐ, BS. Trần Thị Bình thực hiện.',
    reach: 5000,
  });

  assert.equal(res.label, 'VIOLATION');
  assert.ok(res.confidence >= 0.7);
  assert.ok(res.violationTypes.includes('FALSE_CLAIM'));
  assert.ok(res.violationTypes.includes('OUT_OF_SCOPE'));
  assert.equal(res.extracted.matchedFacility?.code, 'NK-SGS');
  assert.equal(res.extracted.licenseChecks[0]?.status, 'VALID');
  assert.equal(res.extracted.doctorChecks[0]?.status, 'VALID');
  assert.ok(res.legalRefs.length >= 1);
});

test('AiAnalyzerService: marks compliant non-violating clinic ad as NO_VIOLATION', async () => {
  const ai = createAnalyzer();
  const res = await ai.analyze({
    title: 'Lịch khám nha khoa',
    text: 'Nha khoa Sài Gòn Smile thông báo lịch làm việc dịch vụ trám răng định kỳ từ 8h đến 17h.',
  });
  assert.equal(res.label, 'NO_VIOLATION');
  assert.equal(res.isMedicalRelated, true);
  assert.ok(res.confidence < 0.4);
});

test('AiAnalyzerService: gracefully falls back to built-in rules when AI_SERVICE_URL is unreachable', async () => {
  const ai = createAnalyzer({ externalUrl: 'http://127.0.0.1:59999/unreachable' });
  const res = await ai.analyze({
    text: 'Thẩm mỹ viện Bella nâng mũi cam kết khỏi hẳn 100%, không tác dụng phụ.',
  });
  assert.equal(res.label, 'VIOLATION');
  assert.ok(res.violationTypes.includes('UNLICENSED_OPERATION'));
  assert.ok(res.violationTypes.includes('FALSE_CLAIM'));
});

// =====================================================================
// 4. QueueService Resilient Disabled Mode
// =====================================================================
test('QueueService: disabled mode does not crash and reports unhealthy cleanly', async () => {
  const qs = new QueueService(null);
  assert.equal(qs.isEnabled(), false);
  const hc = await qs.healthCheck();
  assert.equal(hc.healthy, false);
  await assert.rejects(() => qs.publishCrawlJobToAI(1), /RabbitMQ not configured/);
});
