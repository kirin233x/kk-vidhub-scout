import { describe, expect, it } from "vitest";
import { parseUpload, scanUploads } from "./manual-library";
import { verifyLinks } from "./auto-save115";
import type { MediaSearchCandidate } from "@media-track/workflow";

describe("manual-library non-standard filename parsing", () => {
  it("parses movies with leading brackets, leading years, release tags, dual titles, and folder fallback", () => {
    expect(parseUpload("[阳光电影]星海旅行者.2015.HD720P高清中字.mp4", [], "movie")).toMatchObject({
      type: "movie",
      title: "星海旅行者",
      year: 2015,
    });
    expect(parseUpload("2015.星海旅行者.HD720P高清中字.mp4", [], "movie")).toMatchObject({
      type: "movie",
      title: "星海旅行者",
      year: 2015,
    });
    expect(parseUpload("星海旅行者.Star.Voyager.2015.720p.UNCUT.HDRip.mkv", [], "movie")).toMatchObject({
      type: "movie",
      title: "星海旅行者 Star Voyager",
      altTitles: ["星海旅行者", "Star Voyager"],
      year: 2015,
    });
    expect(parseUpload("video.mp4", ["星海旅行者 (2015)"], "movie")).toMatchObject({
      type: "movie",
      title: "星海旅行者",
      year: 2015,
    });
  });

  it("parses TV episodes with EP/E/第N话/numeric names inside show folders", () => {
    expect(parseUpload("EP01.1080p.mkv", ["云海往事 (2019)"], "tv")).toMatchObject({
      type: "tv",
      title: "云海往事",
      year: 2019,
      code: "S01E01",
    });
    expect(parseUpload("[04].mp4", ["云海往事 (2019)", "Season 2"], "tv")).toMatchObject({
      type: "tv",
      title: "云海往事",
      year: 2019,
      season: 2,
      code: "S02E04",
    });
    expect(parseUpload("第12话.mkv", ["云海往事 (2019)"], "tv")).toMatchObject({
      type: "tv",
      title: "云海往事",
      code: "S01E12",
    });
  });

  it("resolves dual-language movie files via scanUploads without false matches", async () => {
    const candidate: MediaSearchCandidate = {
      tmdbId: 123456,
      mediaType: "movie",
      title: "星海旅行者",
      originalTitle: "별의 여행자",
      year: 2015,
      overview: "",
      posterPath: null,
      backdropPath: null,
      seasons: [],
    };
    const res = await scanUploads(
      "acct_1",
      "cs_1",
      { movie: "100", tv: "200" },
      async (dir) =>
        dir === "100"
          ? [{ fid: "555", n: "星海旅行者.Star.Voyager.2015.720p.UNCUT.HDRip.mkv", s: 1024000 }]
          : [],
      async (q) => (q === "星海旅行者" ? [candidate] : []),
      [],
    );
    expect(res.skipped).toBe(0);
    expect(res.states).toHaveLength(1);
    expect(res.states[0]?.title.tmdbId).toBe(123456);
  });
});

describe("auto-save115 verifyLinks Markdown magnet extraction", () => {
  it("extracts Markdown-labeled magnets including nested brackets and rejects reversed-title false matches", async () => {
    const h1 = "95c9de5700000000000000000000000000000001";
    const h2 = "95c9de5700000000000000000000000000000002";
    const h3 = "95c9de5700000000000000000000000000000003";
    const hits = [
      {
        title: "《星海旅行者1》",
        url: "https://example.test/dy/4313.html",
        snippet: [
          `* [星海旅行者.별의 여행자.Mothers.Friend.2015.720p.UNCUT.HDRip.x264.AAC-HeiGuo](magnet:?xt=urn:btih:${h1}) _1\\.9 GB_`,
          `* [星海旅行者.Mother.s Friend.2015.KR.HDRip.1280x720p.x264.AAC-KOOK.[韩语中字]](magnet:?xt=urn:btih:${h2})`,
          `* [朋友的妈妈.Buddy.s Mom.2015.720p.x264.韩语中字](magnet:?xt=urn:btih:${h3})`,
        ].join("\n"),
      },
    ];
    const out = await verifyLinks("星海旅行者", hits);
    expect(out.map((x) => ({ title: x.title, url: x.url }))).toEqual([
      {
        title: "星海旅行者.별의 여행자.Mothers.Friend.2015.720p.UNCUT.HDRip.x264.AAC-HeiGuo",
        url: `magnet:?xt=urn:btih:${h1}`,
      },
      {
        title: "星海旅行者.Mother.s Friend.2015.KR.HDRip.1280x720p.x264.AAC-KOOK.[韩语中字]",
        url: `magnet:?xt=urn:btih:${h2}`,
      },
    ]);
  });
});
