import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type pg from 'pg';
import { createApp } from '../../src/app.js';
import { createTestDb, tearDownTestDb } from '../helpers/testDb.js';
import { sha256, generateCsrfToken } from '../../src/crypto/tokens.js';
import { getConfig } from '../../src/config/env.js';

function buildTestZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const dataBuf = Buffer.from(file.content, 'utf8');
    const compressed = zlib.deflateRawSync(dataBuf);
    const crc = zlib.crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc >>> 0, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc >>> 0, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

const SAMPLE_INSTAGRAM_CSV = Buffer.concat([
  Buffer.from([0xef, 0xbb, 0xbf]),
  Buffer.from(
    [
      '"Post ID","Account ID","Account username","Account name",Description,"Duration (sec)","Publish time",Permalink,"Post type","Data comment",Date,Views,Reach,Likes,Shares,Follows,Comments,Saves',
      '17974319361197394,17841475183576332,savelixhospital1826,SAVELIX,"Empowering students.",0,"12/03/2026 02:26",https://www.instagram.com/p/Dge6aO8oMzC/,"IG carousel",,Lifetime,423,170,12,0,0,0,1',
      '18012537113990908,17841470976576240,manasu_mukkiyam,"Dr.Jaya_Psychologist (மன நல ஆலோசகர்)","“A Path filled with a 💯Dreams ❤️\n.\n.#psychologist #trendingreels",49,"11/30/2026 09:24",https://www.instagram.com/reel/DgX7im0OaKW/,"IG reel",,Lifetime,1558,1314,23,0,0,0,0',
      '18082208771477747,17841475183576332,savelixhospital1826,SAVELIX,"Nursing Posting 💙",41,"11/23/2026 05:58",https://www.instagram.com/reel/DgFhnN-AjWv/,"IG reel",,Lifetime,426,299,8,3,0,0,0'
    ].join('\n'),
    'utf8'
  )
]);

describe('Social Analytics CSV/ZIP Import & Historical Reporting Integration', () => {
  let pool: pg.Pool;
  let app: ReturnType<typeof createApp>;

  const ADMIN_ID = '11111111-1111-1111-1111-111111111111';
  const COORD_ID = '22222222-2222-2222-2222-222222222222';
  const SUPER_ADMIN_ID = '33333333-3333-3333-3333-333333333333';
  const ADMIN_SESSION = 'sess_social_admin_token_123456';
  const COORD_SESSION = 'sess_social_coord_token_123456';
  const SUPER_SESSION = 'sess_social_super_token_123456';
  let adminCsrf = '';
  let coordCsrf = '';
  let superCsrf = '';

  beforeEach(async () => {
    const testDb = createTestDb();
    pool = testDb.pool;
    app = createApp();

    const config = getConfig();
    adminCsrf = generateCsrfToken(ADMIN_SESSION, config.CSRF_SECRET);
    coordCsrf = generateCsrfToken(COORD_SESSION, config.CSRF_SECRET);
    superCsrf = generateCsrfToken(SUPER_SESSION, config.CSRF_SECRET);

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES
         ($1, 'admin@savelix.example', 'hash1', 'Clinic Admin', '+919876543210', 'admin', TRUE),
         ($2, 'coord@savelix.example', 'hash2', 'Coordinator', '+919876543211', 'clinical_coordinator', TRUE),
         ($3, 'super@savelix.example', 'hash3', 'Director', '+919876543212', 'super_admin', TRUE)`,
      [ADMIN_ID, COORD_ID, SUPER_ADMIN_ID]
    );

    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
       VALUES
         ($1, $2, NOW() + INTERVAL '2 hours'),
         ($3, $4, NOW() + INTERVAL '2 hours'),
         ($5, $6, NOW() + INTERVAL '2 hours')`,
      [ADMIN_ID, sha256(ADMIN_SESSION), COORD_ID, sha256(COORD_SESSION), SUPER_ADMIN_ID, sha256(SUPER_SESSION)]
    );
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  it('enforces upload RBAC (super_admin/admin only) and CSRF protection while allowing coordinator reads', async () => {
    // Coordinator upload rejected with 403
    const coordUploadRes = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=test.csv&snapshotDate=2026-12-12')
      .set('Cookie', [`savelix_session=${COORD_SESSION}`])
      .set('X-CSRF-Token', coordCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_INSTAGRAM_CSV);

    expect(coordUploadRes.status).toBe(403);
    expect(coordUploadRes.body.error.code).toBe('FORBIDDEN_ROLE');

    // Admin upload without CSRF rejected with 403
    const missingCsrfRes = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=test.csv&snapshotDate=2026-12-12')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_INSTAGRAM_CSV);

    expect(missingCsrfRes.status).toBe(403);
    expect(missingCsrfRes.body.error.code).toBe('CSRF_TOKEN_MISSING');

    // Coordinator read succeeds
    const coordReadRes = await request(app)
      .get('/api/v1/crm/analytics/instagram/report')
      .set('Cookie', [`savelix_session=${COORD_SESSION}`]);

    expect(coordReadRes.status).toBe(200);
    expect(coordReadRes.body.data.has_data).toBe(false);

    // Super Admin upload succeeds
    const superUploadRes = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=super.csv&snapshotDate=2026-12-12')
      .set('Cookie', [`savelix_session=${SUPER_SESSION}`])
      .set('X-CSRF-Token', superCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_INSTAGRAM_CSV);

    expect(superUploadRes.status).toBe(201);
    expect(superUploadRes.body.data.rows_imported).toBe(2);
    expect(superUploadRes.body.data.rows_ignored).toBe(1);

    // Failed import (invalid metric on row 2) rolls back completely with 0 rows added
    const badMultiRow = Buffer.from(
      [
        '"Post ID","Account ID","Account username","Account name",Description,"Duration (sec)","Publish time",Permalink,"Post type","Data comment",Date,Views,Reach,Likes,Shares,Follows,Comments,Saves',
        '17974319361197394,17841475183576332,savelixhospital1826,"SAVELIX","Row 1",0,"12/03/2026 02:26",https://www.instagram.com/p/Dge6aO8oMzC/,"IG carousel",,Lifetime,100,90,5,0,0,0,0',
        '18082208771477747,17841475183576332,savelixhospital1826,"SAVELIX","Row 2",41,"11/23/2026 05:58",https://www.instagram.com/reel/DgFhnN-AjWv/,"IG reel",,Lifetime,not_a_number,90,5,0,0,0,0'
      ].join('\n'),
      'utf8'
    );
    const badUploadRes = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=bad-row2.csv&snapshotDate=2026-12-10')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(badMultiRow);
    expect(badUploadRes.status).toBe(400);

    const dec10Report = await request(app)
      .get('/api/v1/crm/analytics/instagram/report?snapshotDate=2026-12-10')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(dec10Report.body.data.has_data).toBe(false);
    expect(dec10Report.body.data.posts).toEqual([]);
  });

  it('imports Instagram CSV strictly for savelixhospital1826, prevents duplicates, preserves multi-date snapshots, and preserves historical manasu_mukkiyam records during replacement', async () => {
    // Seed historical manasu_mukkiyam (17841470976576240) import & metric record on 2026-12-12
    const igSourceRes = await pool.query<{ id: string }>(
      `INSERT INTO analytics_sources (source_type, display_name, is_enabled, sync_status)
       VALUES ('instagram', 'Instagram Clinical Outreach (CSV)', TRUE, 'HEALTHY')
       ON CONFLICT (source_type) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id`
    );
    const igSourceId = igSourceRes.rows[0].id;
    const legacyImportRes = await pool.query<{ id: string }>(
      `INSERT INTO analytics_csv_imports (
         source_id, uploaded_by, file_name, file_size_bytes, file_sha256,
         import_mode, status, snapshot_date, rows_total, rows_imported, rows_ignored, records_upserted, metadata
       )
       VALUES ($1, $2, 'legacy-manasu.csv', 256, $3, 'standard', 'SUCCESS', '2026-12-12', 1, 1, 0, 1, $4::jsonb)
       RETURNING id`,
      [
        igSourceId,
        ADMIN_ID,
        sha256('legacy-manasu-import'),
        JSON.stringify({ account_id: '17841470976576240', account_username: 'manasu_mukkiyam' })
      ]
    );
    const legacyImportId = legacyImportRes.rows[0].id;
    const legacyDimHash = sha256('account_id:17841470976576240|post_id:18012537113990908');
    await pool.query(
      `INSERT INTO analytics_metric_records (
         source_id, metric_key, metric_value, dimensions, dimensions_hash,
         reporting_period_start, reporting_period_end, granularity, last_import_id
       )
       VALUES ($1, 'views', 1558, $2::jsonb, $3, '2026-12-12', '2026-12-12', 'lifetime', $4)`,
      [
        igSourceId,
        JSON.stringify({
          ingestion_origin: 'csv',
          scope: 'post_lifetime',
          account_id: '17841470976576240',
          account_username: 'manasu_mukkiyam',
          post_id: '18012537113990908'
        }),
        legacyDimHash,
        legacyImportId
      ]
    );

    const resDay1 = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=Nov-12-2026_Dec-11-2026_1690198549430479.csv&snapshotDate=2026-12-11')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_INSTAGRAM_CSV);

    expect(resDay1.status).toBe(201);
    expect(resDay1.body.data.rows_imported).toBe(2);
    expect(resDay1.body.data.rows_ignored).toBe(1);
    expect(resDay1.body.data.records_upserted).toBe(14);

    // Same file on same snapshotDate rejected as duplicate
    const dupRes = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=Nov-12-2026_Dec-11-2026_1690198549430479.csv&snapshotDate=2026-12-11')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_INSTAGRAM_CSV);

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_CSV_IMPORT');

    // Updated snapshot on a later date (2026-12-12) preserves Day 1 snapshot
    const updatedCsv = Buffer.from(
      [
        '"Post ID","Account ID","Account username","Account name",Description,"Duration (sec)","Publish time",Permalink,"Post type","Data comment",Date,Views,Reach,Likes,Shares,Follows,Comments,Saves',
        '17974319361197394,17841475183576332,savelixhospital1826,"SAVELIX","Updated",0,"12/03/2026 02:26",https://www.instagram.com/p/Dge6aO8oMzC/,"IG carousel",,Lifetime,1800,1500,30,1,0,1,2'
      ].join('\n'),
      'utf8'
    );

    const resDay2 = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=dec12.csv&snapshotDate=2026-12-12')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(updatedCsv);

    expect(resDay2.status).toBe(201);

    // Replace only snapshotDate 2026-12-12 for savelixhospital1826; verify 2026-12-11 and manasu_mukkiyam remain unchanged
    const correctedDay2Csv = Buffer.from(
      [
        '"Post ID","Account ID","Account username","Account name",Description,"Duration (sec)","Publish time",Permalink,"Post type","Data comment",Date,Views,Reach,Likes,Shares,Follows,Comments,Saves',
        '17974319361197394,17841475183576332,savelixhospital1826,"SAVELIX","Corrected",0,"12/03/2026 02:26",https://www.instagram.com/p/Dge6aO8oMzC/,"IG carousel",,Lifetime,1850,1520,31,1,0,1,2'
      ].join('\n'),
      'utf8'
    );

    const replaceRes = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=dec12-fixed.csv&snapshotDate=2026-12-12&mode=replace')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(correctedDay2Csv);

    expect(replaceRes.status).toBe(201);

    const reportDay1 = await request(app)
      .get('/api/v1/crm/analytics/instagram/report?snapshotDate=2026-12-11')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(reportDay1.body.data.account_id).toBe('17841475183576332');
    expect(reportDay1.body.data.account_username).toBe('savelixhospital1826');
    expect(reportDay1.body.data.posts).toHaveLength(2);
    expect(reportDay1.body.data.snapshot_totals.views).toBe(849);

    const reportDay2 = await request(app)
      .get('/api/v1/crm/analytics/instagram/report?snapshotDate=2026-12-12')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(reportDay2.body.data.posts).toHaveLength(1);
    expect(reportDay2.body.data.posts[0].views).toBe(1850);
    expect(reportDay2.body.data.import_history.some((h: { id: string }) => h.id === legacyImportId)).toBe(false);

    const overviewRes = await request(app)
      .get('/api/v1/crm/analytics/overview')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    const igSourceOverview = overviewRes.body.data.sources.find(
      (s: { source_type: string }) => s.source_type === 'instagram'
    );
    expect(igSourceOverview.metrics_summary.views).toBe(1850);

    // Confirm historical manasu_mukkiyam record on 2026-12-12 was NOT deleted by replace
    const legacyRowCheck = await pool.query<{ metric_value: string }>(
      `SELECT metric_value FROM analytics_metric_records WHERE last_import_id = $1`,
      [legacyImportId]
    );
    expect(legacyRowCheck.rows).toHaveLength(1);
    expect(Number(legacyRowCheck.rows[0].metric_value)).toBe(1558);

    // Non-existent snapshot date returns has_data=false without substituting another date
    const emptySnapshot = await request(app)
      .get('/api/v1/crm/analytics/instagram/report?snapshotDate=2026-12-01')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(emptySnapshot.body.data.has_data).toBe(false);
    expect(emptySnapshot.body.data.posts).toEqual([]);
  });

  it('scopes Instagram duplicate CSV check by account_id so identical SHA-256 and snapshotDate work independently across accounts', async () => {
    const sharedSha256 = crypto.createHash('sha256').update(SAMPLE_INSTAGRAM_CSV).digest('hex');

    const igSourceRes = await pool.query<{ id: string }>(
      `INSERT INTO analytics_sources (source_type, display_name, is_enabled, sync_status)
       VALUES ('instagram', 'Instagram Clinical Outreach (CSV)', TRUE, 'HEALTHY')
       ON CONFLICT (source_type) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id`
    );
    const igSourceId = igSourceRes.rows[0].id;

    // Seed an earlier import for previous account manasu_mukkiyam with the exact same CSV SHA-256 & snapshotDate
    const legacyImportRes = await pool.query<{ id: string }>(
      `INSERT INTO analytics_csv_imports (
         source_id, uploaded_by, file_name, file_size_bytes, file_sha256,
         import_mode, status, snapshot_date, rows_total, rows_imported, rows_ignored, records_upserted, metadata
       )
       VALUES ($1, $2, 'Nov-12-2026_Dec-11-2026_1690198549430479.csv', $3, $4, 'standard', 'SUCCESS', '2026-12-11', 3, 1, 2, 7, $5::jsonb)
       RETURNING id`,
      [
        igSourceId,
        ADMIN_ID,
        SAMPLE_INSTAGRAM_CSV.length,
        sharedSha256,
        JSON.stringify({ account_id: '17841470976576240', account_username: 'manasu_mukkiyam' })
      ]
    );
    const legacyImportId = legacyImportRes.rows[0].id;
    const legacyDimHash = sha256('account_id:17841470976576240|post_id:18012537113990908');
    await pool.query(
      `INSERT INTO analytics_metric_records (
         source_id, metric_key, metric_value, dimensions, dimensions_hash,
         reporting_period_start, reporting_period_end, granularity, last_import_id
       )
       VALUES ($1, 'views', 1558, $2::jsonb, $3, '2026-12-11', '2026-12-11', 'lifetime', $4)`,
      [
        igSourceId,
        JSON.stringify({
          ingestion_origin: 'csv',
          scope: 'post_lifetime',
          account_id: '17841470976576240',
          account_username: 'manasu_mukkiyam',
          post_id: '18012537113990908'
        }),
        legacyDimHash,
        legacyImportId
      ]
    );

    // First import of the exact same CSV SHA-256 & snapshotDate for SAVELIX (17841475183576332) must succeed
    const savelixUploadRes = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=Nov-12-2026_Dec-11-2026_1690198549430479.csv&snapshotDate=2026-12-11')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_INSTAGRAM_CSV);

    expect(savelixUploadRes.status).toBe(201);
    expect(savelixUploadRes.body.data.rows_imported).toBe(2);
    expect(savelixUploadRes.body.data.rows_ignored).toBe(1);
    expect(savelixUploadRes.body.data.records_upserted).toBe(14);

    // Second upload of the exact same CSV SHA-256 & snapshotDate for SAVELIX itself must still reject as duplicate
    const savelixDupRes = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=Nov-12-2026_Dec-11-2026_1690198549430479.csv&snapshotDate=2026-12-11')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_INSTAGRAM_CSV);

    expect(savelixDupRes.status).toBe(409);
    expect(savelixDupRes.body.error.code).toBe('DUPLICATE_CSV_IMPORT');

    // Verify previous account's import history & metric record remain completely intact in DB
    const legacyImportCheck = await pool.query<{ id: string }>(
      'SELECT id FROM analytics_csv_imports WHERE id = $1',
      [legacyImportId]
    );
    expect(legacyImportCheck.rows).toHaveLength(1);

    const legacyMetricCheck = await pool.query<{ metric_value: string }>(
      'SELECT metric_value FROM analytics_metric_records WHERE last_import_id = $1',
      [legacyImportId]
    );
    expect(legacyMetricCheck.rows).toHaveLength(1);
    expect(Number(legacyMetricCheck.rows[0].metric_value)).toBe(1558);

    // Verify SAVELIX report only includes SAVELIX import history and posts
    const reportRes = await request(app)
      .get('/api/v1/crm/analytics/instagram/report?snapshotDate=2026-12-11')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.data.posts).toHaveLength(2);
    expect(reportRes.body.data.snapshot_totals.views).toBe(849);
    expect(reportRes.body.data.import_history).toHaveLength(1);
    expect(reportRes.body.data.import_history[0].id).toBe(savelixUploadRes.body.data.import_id);
  });

  it('imports YouTube ZIP, preserves zeros, separates export vs daily end dates, and preserves non-CSV records during replace', async () => {
    // Seed an API-originated (last_import_id IS NULL) YouTube record to prove replace never deletes non-CSV records
    await pool.query(
      `INSERT INTO analytics_sources (source_type, display_name, is_enabled, sync_status)
       VALUES ('youtube', 'YouTube Clinical Outreach & Analytics', FALSE, 'NOT_CONFIGURED')
       ON CONFLICT (source_type) DO NOTHING`
    );
    const ytSourceRes = await pool.query<{ id: string }>("SELECT id FROM analytics_sources WHERE source_type = 'youtube'");
    const ytSourceId = ytSourceRes.rows[0].id;
    const apiDimHash = crypto.createHash('sha256').update('{"scope":"api_legacy"}').digest('hex');

    await pool.query(
      `INSERT INTO analytics_metric_records (
         source_id, metric_key, metric_value, dimensions, dimensions_hash,
         reporting_period_start, reporting_period_end, granularity, last_import_id
       )
       VALUES ($1, 'views', 999, '{"scope":"api_legacy"}'::jsonb, $2, '2026-11-15', '2026-11-15', 'daily', NULL)`,
      [ytSourceId, apiDimHash]
    );

    const totalsLines = ['Date,Views'];
    for (let d = 14; d <= 30; d++) {
      totalsLines.push(`2026-11-${String(d).padStart(2, '0')},0`);
    }
    for (let d = 1; d <= 11; d++) {
      totalsLines.push(`2026-12-${String(d).padStart(2, '0')},0`);
    }

    const zip1 = buildTestZip([
      {
        name: 'Table data.csv',
        content: [
          'Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Thumbnail impressions,Thumbnail click-through rate (%)',
          'Total,,,,0,0,0,0,0'
        ].join('\n')
      },
      {
        name: 'Chart data.csv',
        content: 'Date,Content,Video title,Video publish time,Duration,Views\n'
      },
      {
        name: 'Totals.csv',
        content: totalsLines.join('\n')
      }
    ]);

    const importRes = await request(app)
      .post(
        '/api/v1/crm/analytics/youtube/import?fileName=' +
          encodeURIComponent('Content 2026-11-14_2026-12-12 SAVELIX.zip')
      )
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(zip1);

    expect(importRes.status).toBe(201);
    expect(importRes.body.data.reporting_period_end).toBe('2026-12-12');
    expect(importRes.body.data.daily_data_end).toBe('2026-12-11');

    // Duplicate upload returns 409
    const dupRes = await request(app)
      .post('/api/v1/crm/analytics/youtube/import?fileName=dup.zip')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(zip1);
    expect(dupRes.status).toBe(409);

    // Corrected ZIP in replace mode updates CSV rows while preserving API-originated row (last_import_id IS NULL)
    const zip2 = buildTestZip([
      {
        name: 'Table data.csv',
        content: [
          'Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Thumbnail impressions,Thumbnail click-through rate (%)',
          'Total,,,,5,0.2,1,20,10'
        ].join('\n')
      },
      {
        name: 'Chart data.csv',
        content: 'Date,Content,Video title,Video publish time,Duration,Views\n'
      },
      {
        name: 'Totals.csv',
        content: ['Date,Views', '2026-11-14,0', '2026-11-15,5'].join('\n')
      }
    ]);

    const replaceRes = await request(app)
      .post(
        '/api/v1/crm/analytics/youtube/import?mode=replace&fileName=' +
          encodeURIComponent('Content 2026-11-14_2026-11-15 SAVELIX.zip')
      )
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(zip2);

    expect(replaceRes.status).toBe(201);

    // Verify API-originated row (last_import_id IS NULL) still exists untouched
    const apiRowCheck = await pool.query<{ metric_value: string }>(
      `SELECT metric_value FROM analytics_metric_records WHERE source_id = $1 AND dimensions_hash = $2`,
      [ytSourceId, apiDimHash]
    );
    expect(apiRowCheck.rows).toHaveLength(1);
    expect(Number(apiRowCheck.rows[0].metric_value)).toBe(999);

    // Verify single-day historical filter and non-existent range behavior
    const dayRes = await request(app)
      .get('/api/v1/crm/analytics/youtube/report?startDate=2026-11-15&endDate=2026-11-15')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(dayRes.status).toBe(200);
    expect(dayRes.body.data.daily_views).toEqual([{ date: '2026-11-15', views: 5 }]);

    const emptyRangeRes = await request(app)
      .get('/api/v1/crm/analytics/youtube/report?startDate=2026-09-01&endDate=2026-09-10')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(emptyRangeRes.body.data.has_data).toBe(false);
    expect(emptyRangeRes.body.data.daily_views).toEqual([]);
  });

  it('preserves Website Analytics and Meta Ads OAuth routes untouched', async () => {
    const websiteRes = await request(app)
      .get('/api/v1/crm/analytics/website?days=14')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(websiteRes.status).toBe(200);
    expect(websiteRes.body.success).toBe(true);

    const metaOAuthRes = await request(app)
      .get('/api/v1/crm/analytics/oauth/meta/url')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(metaOAuthRes.status).toBe(200);
    expect(metaOAuthRes.body.data.platform).toBe('meta');
  });

  it('never overwrites, claims ownership of, or deletes API-originated Meta Ads, Meta Organic, or YouTube records', async () => {
    // Seed API-originated records (last_import_id IS NULL) across youtube, meta_ads, and meta_organic
    await pool.query(
      `INSERT INTO analytics_sources (source_type, display_name, is_enabled, sync_status)
       VALUES
         ('youtube', 'YouTube Clinical Outreach & Analytics', TRUE, 'HEALTHY'),
         ('meta_ads', 'Meta Paid Ads (Campaign Attribution)', TRUE, 'HEALTHY'),
         ('meta_organic', 'Facebook & Legacy Meta (OAuth)', TRUE, 'HEALTHY')
       ON CONFLICT (source_type) DO NOTHING`
    );

    const srcRes = await pool.query<{ id: string; source_type: string }>(
      "SELECT id, source_type FROM analytics_sources WHERE source_type IN ('youtube', 'meta_ads', 'meta_organic')"
    );
    const idByType = Object.fromEntries(srcRes.rows.map((r) => [r.source_type, r.id]));

    // 1) YouTube API row with matching scope name ("channel_total") on overlapping date 2026-11-15
    const ytChannelTotalApiHash = crypto.createHash('sha256').update('{"scope":"channel_total"}').digest('hex');
    await pool.query(
      `INSERT INTO analytics_metric_records (
         source_id, metric_key, metric_value, dimensions, dimensions_hash,
         reporting_period_start, reporting_period_end, granularity, last_import_id
       )
       VALUES ($1, 'views', 888, '{"scope":"channel_total"}'::jsonb, $2, '2026-11-15', '2026-11-15', 'daily', NULL)`,
      [idByType['youtube'], ytChannelTotalApiHash]
    );

    // 2) Meta Ads & Meta Organic API rows
    const metaHash = crypto.createHash('sha256').update('{"campaign":"awareness"}').digest('hex');
    await pool.query(
      `INSERT INTO analytics_metric_records (
         source_id, metric_key, metric_value, dimensions, dimensions_hash,
         reporting_period_start, reporting_period_end, granularity, last_import_id
       )
       VALUES
         ($1, 'clicks', 120, '{"campaign":"awareness"}'::jsonb, $3, '2026-11-15', '2026-11-15', 'daily', NULL),
         ($2, 'impressions', 450, '{"campaign":"awareness"}'::jsonb, $3, '2026-11-15', '2026-11-15', 'daily', NULL)`,
      [idByType['meta_ads'], idByType['meta_organic'], metaHash]
    );

    // Perform standard YouTube CSV import, corrected YouTube replace import, and Instagram import
    const ytZip = buildTestZip([
      {
        name: 'Table data.csv',
        content: [
          'Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Thumbnail impressions,Thumbnail click-through rate (%)',
          'Total,,,,12,0.5,1,30,10'
        ].join('\n')
      },
      {
        name: 'Chart data.csv',
        content: 'Date,Content,Video title,Video publish time,Duration,Views\n'
      },
      {
        name: 'Totals.csv',
        content: ['Date,Views', '2026-11-14,4', '2026-11-15,8'].join('\n')
      }
    ]);

    const ytImport = await request(app)
      .post('/api/v1/crm/analytics/youtube/import?fileName=' + encodeURIComponent('Content 2026-11-14_2026-11-15 SAVELIX.zip'))
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(ytZip);
    expect(ytImport.status).toBe(201);

    const ytReplace = await request(app)
      .post('/api/v1/crm/analytics/youtube/import?mode=replace&fileName=' + encodeURIComponent('Content 2026-11-14_2026-11-15 SAVELIX.zip'))
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(ytZip);
    expect(ytReplace.status).toBe(201);

    const igImport = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=ig.csv&snapshotDate=2026-11-15')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_INSTAGRAM_CSV);
    expect(igImport.status).toBe(201);

    // Assert YouTube API row still has last_import_id IS NULL and original value 888
    const ytApiCheck = await pool.query<{ metric_value: string; last_import_id: string | null }>(
      `SELECT metric_value, last_import_id
       FROM analytics_metric_records
       WHERE source_id = $1 AND dimensions_hash = $2`,
      [idByType['youtube'], ytChannelTotalApiHash]
    );
    expect(ytApiCheck.rows).toHaveLength(1);
    expect(Number(ytApiCheck.rows[0].metric_value)).toBe(888);
    expect(ytApiCheck.rows[0].last_import_id).toBeNull();

    // Assert Meta Ads & Meta Organic API rows remain untouched
    const metaCheck = await pool.query<{ source_id: string; metric_value: string; last_import_id: string | null }>(
      `SELECT source_id, metric_value, last_import_id
       FROM analytics_metric_records
       WHERE source_id IN ($1, $2)`,
      [idByType['meta_ads'], idByType['meta_organic']]
    );
    expect(metaCheck.rows).toHaveLength(2);
    expect(metaCheck.rows.every((r) => r.last_import_id === null)).toBe(true);

    // 3) Direct unique-key collision guard: if an API row (last_import_id IS NULL) shares the exact CSV dimensions_hash,
    // ON CONFLICT ... WHERE last_import_id IS NOT NULL must refuse to overwrite or claim ownership and roll back cleanly.
    const exactCollisionHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ ingestion_origin: 'csv', scope: 'channel_total' }))
      .digest('hex');

    await pool.query(
      `INSERT INTO analytics_metric_records (
         source_id, metric_key, metric_value, dimensions, dimensions_hash,
         reporting_period_start, reporting_period_end, granularity, last_import_id
       )
       VALUES ($1, 'views', 777, '{"scope":"channel_total"}'::jsonb, $2, '2026-10-01', '2026-10-01', 'daily', NULL)`,
      [idByType['youtube'], exactCollisionHash]
    );

    const collisionZip = buildTestZip([
      {
        name: 'Totals.csv',
        content: ['Date,Views', '2026-10-01,10'].join('\n')
      }
    ]);

    const collisionRes = await request(app)
      .post('/api/v1/crm/analytics/youtube/import?fileName=' + encodeURIComponent('Content 2026-10-01_2026-10-01 SAVELIX.zip'))
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(collisionZip);

    expect(collisionRes.status).toBe(409);
    expect(collisionRes.body.error.code).toBe('ANALYTICS_OWNERSHIP_CONFLICT');

    const postCollisionCheck = await pool.query<{ metric_value: string; last_import_id: string | null }>(
      `SELECT metric_value, last_import_id
       FROM analytics_metric_records
       WHERE source_id = $1 AND reporting_period_start = '2026-10-01'::date AND dimensions_hash = $2`,
      [idByType['youtube'], exactCollisionHash]
    );
    expect(postCollisionCheck.rows).toHaveLength(1);
    expect(Number(postCollisionCheck.rows[0].metric_value)).toBe(777);
    expect(postCollisionCheck.rows[0].last_import_id).toBeNull();
  });
});

describe('Pre-Migration 004 Schema Compatibility (Migrations 001–003)', () => {
  let pool: pg.Pool;
  let app: ReturnType<typeof createApp>;
  const ADMIN_ID = '44444444-4444-4444-4444-444444444444';
  const ADMIN_SESSION = 'sess_pre004_admin_token_123456';
  let adminCsrf = '';

  beforeEach(async () => {
    const testDb = createTestDb({ skipMigration004: true });
    pool = testDb.pool;
    app = createApp();

    const config = getConfig();
    adminCsrf = generateCsrfToken(ADMIN_SESSION, config.CSRF_SECRET);

    await pool.query(
      `INSERT INTO users (id, email, password_hash, full_name, phone_e164, role, is_active)
       VALUES ($1, 'pre004admin@savelix.example', 'hash1', 'Pre004 Admin', '+919876543219', 'admin', TRUE)`,
      [ADMIN_ID]
    );

    await pool.query(
      `INSERT INTO user_sessions (user_id, session_token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '2 hours')`,
      [ADMIN_ID, sha256(ADMIN_SESSION)]
    );
  });

  afterEach(async () => {
    await tearDownTestDb();
  });

  it('serves overview 200 for Migrations 001–003 sources and returns 503 MIGRATION_004_REQUIRED for CSV endpoints', async () => {
    const seededSources = await pool.query<{ id: string; source_type: string }>(
      `INSERT INTO analytics_sources (source_type, display_name, is_enabled, sync_status)
       VALUES
         ('meta_organic', 'Meta Organic', TRUE, 'HEALTHY'),
         ('meta_ads', 'Meta Ads', TRUE, 'HEALTHY'),
         ('youtube', 'YouTube', TRUE, 'HEALTHY'),
         ('ga4', 'GA4', TRUE, 'HEALTHY')
       RETURNING id, source_type`
    );

    const idByType = Object.fromEntries(seededSources.rows.map((r) => [r.source_type, r.id]));

    await pool.query(
      `INSERT INTO analytics_metric_records (
         source_id, metric_key, metric_value, dimensions, dimensions_hash,
         reporting_period_start, reporting_period_end, granularity
       )
       VALUES
         ($1, 'reach', 300, '{"channel":"meta"}'::jsonb, 'hash_meta_org', '2026-11-01', '2026-11-30', 'monthly'),
         ($2, 'clicks', 45, '{"campaign":"rehab"}'::jsonb, 'hash_meta_ads', '2026-11-01', '2026-11-30', 'daily'),
         ($3, 'views', 888, '{"video":"legacy"}'::jsonb, 'hash_yt_legacy', '2026-11-01', '2026-11-30', 'daily'),
         ($4, 'sessions', 120, '{"page":"/"}'::jsonb, 'hash_ga4_sess', '2026-11-01', '2026-11-30', 'daily')`,
      [idByType['meta_organic'], idByType['meta_ads'], idByType['youtube'], idByType['ga4']]
    );

    // Overview works cleanly without inserting 'instagram' or touching last_import_id
    const overviewRes = await request(app)
      .get('/api/v1/crm/analytics/overview')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);

    expect(overviewRes.status).toBe(200);
    const sources: Array<{ source_type: string; metrics_summary: Record<string, number> | null }> =
      overviewRes.body.data.sources;
    expect(sources.some((s) => s.source_type === 'instagram')).toBe(false);

    const byType = Object.fromEntries(sources.map((s) => [s.source_type, s.metrics_summary]));
    expect(byType['meta_organic']).toEqual({ reach: 300 });
    expect(byType['meta_ads']).toEqual({ clicks: 45 });
    expect(byType['youtube']).toEqual({ views: 888 });
    expect(byType['ga4']).toEqual({ sessions: 120 });

    // YouTube and Instagram report/import return deterministic 503 MIGRATION_004_REQUIRED
    const ytReportRes = await request(app)
      .get('/api/v1/crm/analytics/youtube/report')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(ytReportRes.status).toBe(503);
    expect(ytReportRes.body.error.code).toBe('MIGRATION_004_REQUIRED');
    expect(ytReportRes.body.error.message).toBe('Social CSV analytics requires Migration 004 to be applied.');

    const igReportRes = await request(app)
      .get('/api/v1/crm/analytics/instagram/report')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`]);
    expect(igReportRes.status).toBe(503);
    expect(igReportRes.body.error.code).toBe('MIGRATION_004_REQUIRED');
    expect(igReportRes.body.error.message).toBe('Social CSV analytics requires Migration 004 to be applied.');

    const ytImportRes = await request(app)
      .post('/api/v1/crm/analytics/youtube/import?fileName=test.zip')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(buildTestZip([{ name: 'Totals.csv', content: 'Date,Views\n2026-12-11,10\n' }]));
    expect(ytImportRes.status).toBe(503);
    expect(ytImportRes.body.error.code).toBe('MIGRATION_004_REQUIRED');

    const igImportRes = await request(app)
      .post('/api/v1/crm/analytics/instagram/import?fileName=test.csv&snapshotDate=2026-12-11')
      .set('Cookie', [`savelix_session=${ADMIN_SESSION}`])
      .set('X-CSRF-Token', adminCsrf)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_INSTAGRAM_CSV);
    expect(igImportRes.status).toBe(503);
    expect(igImportRes.body.error.code).toBe('MIGRATION_004_REQUIRED');
  });
});
