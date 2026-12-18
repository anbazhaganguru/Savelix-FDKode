import { describe, it, expect } from 'vitest';
import zlib from 'node:zlib';
import {
  SocialCsvParserService,
  INSTAGRAM_TARGET_ACCOUNT_ID,
  INSTAGRAM_TARGET_USERNAME
} from '../../src/services/SocialCsvParserService.js';

export function buildTestZip(files: Array<{ name: string; content: string }>): Buffer {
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
    localHeader.writeUInt16LE(8, 8); // deflate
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

export const SAMPLE_INSTAGRAM_CSV = Buffer.concat([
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

describe('SocialCsvParserService', () => {
  it('parses Instagram CSV with UTF-8 BOM, quoted multiline Tamil/emoji fields, and filters strictly to savelixhospital1826', () => {
    const parsed = SocialCsvParserService.parseInstagramCsv(
      SAMPLE_INSTAGRAM_CSV,
      'Nov-12-2026_Dec-11-2026_1690198549430479.csv',
      '2026-12-12'
    );

    expect(parsed.snapshotDate).toBe('2026-12-12');
    expect(parsed.reportingPeriodStart).toBe('2026-11-12');
    expect(parsed.reportingPeriodEnd).toBe('2026-12-11');
    expect(parsed.rowsTotal).toBe(3);
    expect(parsed.rowsImported).toBe(2);
    expect(parsed.rowsIgnored).toBe(1);
    expect(parsed.ignoredAccountIds).toEqual(['17841470976576240']);

    const post = parsed.posts[0];
    expect(post.accountId).toBe(INSTAGRAM_TARGET_ACCOUNT_ID);
    expect(post.accountUsername).toBe(INSTAGRAM_TARGET_USERNAME);
    expect(post.postId).toBe('17974319361197394');
    expect(post.publishTime).toBe('2026-12-03 02:26');
    expect(post.durationSec).toBe(0);
    expect(post.views).toBe(423);
    expect(post.reach).toBe(170);
    expect(post.likes).toBe(12);
    expect(post.shares).toBe(0);
    expect(post.follows).toBe(0);
    expect(post.comments).toBe(0);
    expect(post.saves).toBe(1);

    const post2 = parsed.posts[1];
    expect(post2.accountId).toBe(INSTAGRAM_TARGET_ACCOUNT_ID);
    expect(post2.accountUsername).toBe(INSTAGRAM_TARGET_USERNAME);
    expect(post2.postId).toBe('18082208771477747');
    expect(post2.publishTime).toBe('2026-11-23 05:58');
    expect(post2.durationSec).toBe(41);
    expect(post2.views).toBe(426);
    expect(post2.reach).toBe(299);
    expect(post2.likes).toBe(8);
    expect(post2.shares).toBe(3);
    expect(post2.follows).toBe(0);
    expect(post2.comments).toBe(0);
    expect(post2.saves).toBe(0);
  });

  it('rejects Instagram CSV if no rows belong to 17841475183576332', () => {
    const otherOnly = Buffer.from(
      [
        '"Post ID","Account ID","Account username","Account name",Description,"Duration (sec)","Publish time",Permalink,"Post type","Data comment",Date,Views,Reach,Likes,Shares,Follows,Comments,Saves',
        '18012537113990908,17841470976576240,manasu_mukkiyam,"Dr.Jaya_Psychologist","Test",49,"11/30/2026 09:24",https://www.instagram.com/reel/DgX7im0OaKW/,"IG reel",,Lifetime,1558,1314,23,0,0,0,0'
      ].join('\n'),
      'utf8'
    );

    expect(() =>
      SocialCsvParserService.parseInstagramCsv(otherOnly, 'other.csv', '2026-12-12')
    ).toThrow(/No rows matched authorized Instagram account/);
  });

  it('rejects Instagram CSV when Date column is not Lifetime', () => {
    const nonLifetime = Buffer.from(
      [
        '"Post ID","Account ID","Account username","Account name",Description,"Duration (sec)","Publish time",Permalink,"Post type","Data comment",Date,Views,Reach,Likes,Shares,Follows,Comments,Saves',
        '17974319361197394,17841475183576332,savelixhospital1826,"SAVELIX","Desc",0,"12/03/2026 02:26",https://www.instagram.com/p/Dge6aO8oMzC/,"IG carousel",,2026-12-03,423,170,12,0,0,0,1'
      ].join('\n'),
      'utf8'
    );

    expect(() =>
      SocialCsvParserService.parseInstagramCsv(nonLifetime, 'bad.csv', '2026-12-12')
    ).toThrow(/Expected 'Lifetime'/);
  });

  it('parses YouTube 3-file ZIP export, preserving zero Views and separate ZIP export end date vs Totals.csv date range', async () => {
    const totalsLines = ['Date,Views'];
    for (let d = 14; d <= 30; d++) {
      totalsLines.push(`2026-11-${String(d).padStart(2, '0')},0`);
    }
    for (let d = 1; d <= 11; d++) {
      totalsLines.push(`2026-12-${String(d).padStart(2, '0')},0`);
    }

    const zipBuf = buildTestZip([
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

    const parsed = await SocialCsvParserService.parseYouTubeUpload(
      zipBuf,
      'Content 2026-11-14_2026-12-12 SAVELIX Psychiatric Clinic & Rehabilitation Centre.zip'
    );

    expect(parsed.reportingPeriodStart).toBe('2026-11-14');
    expect(parsed.reportingPeriodEnd).toBe('2026-12-12');
    expect(parsed.dailyDataStart).toBe('2026-11-14');
    expect(parsed.dailyDataEnd).toBe('2026-12-11');
    expect(parsed.dailyViews).toHaveLength(28);
    expect(parsed.dailyViews.every((d) => d.views === 0)).toBe(true);
    expect(parsed.dailyViews.some((d) => d.date === '2026-12-12')).toBe(false);
    expect(parsed.periodTotal).toEqual({
      views: 0,
      watchTimeHours: 0,
      subscribers: 0,
      thumbnailImpressions: 0,
      thumbnailCtrPct: 0
    });
    expect(parsed.videos).toEqual([]);
    expect(parsed.videoDailyViews).toEqual([]);
    expect(parsed.warnings[0]).toContain('2026-12-12');
    expect(parsed.warnings[0]).toContain('2026-12-11');
  });

  it('parses future YouTube video-level rows when present in Table data.csv and Chart data.csv', async () => {
    const zipBuf = buildTestZip([
      {
        name: 'Table data.csv',
        content: [
          'Content,Video title,Video publish time,Duration,Views,Watch time (hours),Subscribers,Thumbnail impressions,Thumbnail click-through rate (%)',
          'Total,,,,120,4.5,2,500,6.2',
          'vid_abc123,"Understanding Anxiety","Dec 1, 2026",185,120,4.5,2,500,6.2'
        ].join('\n')
      },
      {
        name: 'Chart data.csv',
        content: [
          'Date,Content,Video title,Video publish time,Duration,Views',
          '2026-12-01,vid_abc123,"Understanding Anxiety","Dec 1, 2026",185,75',
          '2026-12-02,vid_abc123,"Understanding Anxiety","Dec 1, 2026",185,45'
        ].join('\n')
      },
      {
        name: 'Totals.csv',
        content: ['Date,Views', '2026-12-01,75', '2026-12-02,45'].join('\n')
      }
    ]);

    const parsed = await SocialCsvParserService.parseYouTubeUpload(
      zipBuf,
      'Content 2026-12-01_2026-12-02 SAVELIX.zip'
    );

    expect(parsed.videos).toHaveLength(1);
    expect(parsed.videos[0].videoId).toBe('vid_abc123');
    expect(parsed.videos[0].views).toBe(120);
    expect(parsed.videoDailyViews).toHaveLength(2);
    expect(parsed.videoDailyViews[0].views).toBe(75);
  });

  it('rejects invalid file types, oversized payloads, invalid headers, malformed ZIPs, and invalid metric values', async () => {
    expect(() =>
      SocialCsvParserService.parseInstagramCsv(Buffer.from('hello'), 'notes.txt', '2026-12-12')
    ).toThrow(/requires a \.csv file/);

    const oversized = Buffer.alloc(3 * 1024 * 1024 + 10, 0x61);
    expect(() =>
      SocialCsvParserService.parseInstagramCsv(oversized, 'huge.csv', '2026-12-12')
    ).toThrow(/exceeds 3 MB limit/);

    const badHeaders = Buffer.from('Wrong,Headers\n1,2\n', 'utf8');
    expect(() =>
      SocialCsvParserService.parseInstagramCsv(badHeaders, 'bad.csv', '2026-12-12')
    ).toThrow(/Invalid CSV headers/);

    const badMetric = Buffer.from(
      [
        '"Post ID","Account ID","Account username","Account name",Description,"Duration (sec)","Publish time",Permalink,"Post type","Data comment",Date,Views,Reach,Likes,Shares,Follows,Comments,Saves',
        '17974319361197394,17841475183576332,savelixhospital1826,"SAVELIX","Desc",0,"12/03/2026 02:26",https://www.instagram.com/p/Dge6aO8oMzC/,"IG carousel",,Lifetime,-5,170,12,0,0,0,1'
      ].join('\n'),
      'utf8'
    );
    expect(() =>
      SocialCsvParserService.parseInstagramCsv(badMetric, 'neg.csv', '2026-12-12')
    ).toThrow(/Invalid integer value/);

    await expect(
      SocialCsvParserService.parseYouTubeUpload(Buffer.from('not-a-zip-archive'), 'bad.zip')
    ).rejects.toThrow(/not a valid ZIP archive/);
  });
});
