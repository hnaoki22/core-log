import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";

import {
  CoachReplyCard,
  CoachReplyFailed,
  CoachReplyList,
  CoachReplyListView,
  CoachReplyPanel,
  CoachReplyReading,
  coachReplyRequestInit,
  runCoachReplyPanel,
  type CoachPanelState,
  type EnsureResult,
} from "./CoachReply";
import { COACH_TERMS } from "@/lib/coach-reply";

// この環境のテストは DOM なし（Node）なので、最初の描画だけを確かめる（通信のあとの表示は、
// 表示だけの部品に値を渡して確かめる）。テストの文は合成データ。
const REPLY = "「在庫の数字が合わない」と言われたのですね。\n\nその場で、次に何を聞きましたか。\n\nあした、だれに、何を確かめますか。";

describe("CoachReplyCard", () => {
  it("届いた返信は、文と、どの日の記入への返信かを出す", () => {
    const html = renderToStaticMarkup(
      createElement(CoachReplyCard, { view: { state: "delivered", replyDate: "2026-01-06", content: REPLY } })
    );
    expect(html).toContain(COACH_TERMS.name);
    expect(html).toContain(`1/6${COACH_TERMS.replyDateSuffix}`);
    expect(html).toContain("その場で、次に何を聞きましたか。");
    // 段落の改行を保つ
    expect(html).toContain("whitespace-pre-wrap");
    expect(html).not.toContain(COACH_TERMS.pending);
  });

  it("確認待ちは、案内だけを出す（返信の文を持たない）", () => {
    const html = renderToStaticMarkup(
      createElement(CoachReplyCard, { view: { state: "pending", replyDate: "2026-01-06" } })
    );
    expect(html).toContain(COACH_TERMS.pending);
    expect(html).toContain(`1/6${COACH_TERMS.replyDateSuffix}`);
  });

  it("返信の文に入った記号は、文字として出す（タグとして解釈しない）", () => {
    const html = renderToStaticMarkup(
      createElement(CoachReplyCard, {
        view: { state: "delivered", replyDate: "2026-01-06", content: '<script>alert("x")</script>' },
      })
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("読んでいるあいだ・作れなかったとき", () => {
  it("読んでいるあいだの表示", () => {
    expect(renderToStaticMarkup(createElement(CoachReplyReading))).toContain(COACH_TERMS.reading);
  });

  it("作れなかったときは、その旨と、もう一度頼むボタンを出す", () => {
    const html = renderToStaticMarkup(createElement(CoachReplyFailed, { onRetry: () => {} }));
    expect(html).toContain(COACH_TERMS.failed);
    expect(html).toContain(COACH_TERMS.retry);
  });

  it("もう一度頼む先が無いときは、ボタンを出さない", () => {
    const html = renderToStaticMarkup(createElement(CoachReplyFailed));
    expect(html).toContain(COACH_TERMS.failed);
    expect(html).not.toContain(COACH_TERMS.retry);
  });
});

describe("CoachReplyListView（「FB」のタブの一覧）", () => {
  it("返信が無く、作ってもいないときは、まだ無い旨を出す", () => {
    const html = renderToStaticMarkup(createElement(CoachReplyListView, { items: [], reading: false }));
    expect(html).toContain(COACH_TERMS.listHeading);
    expect(html).toContain(COACH_TERMS.listEmpty);
  });

  it("作ってもらっているあいだは、読んでいる表示を出す（「まだ無い」とは出さない）", () => {
    const html = renderToStaticMarkup(createElement(CoachReplyListView, { items: [], reading: true }));
    expect(html).toContain(COACH_TERMS.reading);
    expect(html).not.toContain(COACH_TERMS.listEmpty);
  });

  it("届いた返信と確認待ちを、渡された順に出す", () => {
    const html = renderToStaticMarkup(
      createElement(CoachReplyListView, {
        reading: false,
        items: [
          { state: "pending", replyDate: "2026-01-07" },
          { state: "delivered", replyDate: "2026-01-06", content: REPLY },
        ],
      })
    );
    expect(html.indexOf("1/7")).toBeGreaterThan(-1);
    expect(html.indexOf("1/7")).toBeLessThan(html.indexOf("1/6"));
    expect(html).toContain(COACH_TERMS.pending);
    expect(html).toContain("あした、だれに、何を確かめますか。");
    expect(html).not.toContain(COACH_TERMS.listEmpty);
  });
});

describe("CoachReplyListView：一覧が空のときの案内", () => {
  it("設計図が確認前の人には、確定すると届く旨を出す（「届きます」とだけは出さない）", () => {
    const html = renderToStaticMarkup(
      createElement(CoachReplyListView, { items: [], reading: false, emptyReason: "no_profile" })
    );
    expect(html).toContain(COACH_TERMS.listEmptyNoProfile);
    expect(html).not.toContain(COACH_TERMS.listEmpty);
  });

  it("受け取らない設定の人には、その設定であることと、切り替える場所を出す", () => {
    const html = renderToStaticMarkup(
      createElement(CoachReplyListView, { items: [], reading: false, emptyReason: "opted_out" })
    );
    expect(html).toContain(COACH_TERMS.listEmptyOptedOut);
    expect(html).not.toContain(COACH_TERMS.listEmpty);
    expect(html).not.toContain(COACH_TERMS.reading);
  });

  it("これまでの返信がある人には、案内を出さずに、返信を出す（受け取らない設定に変えたあとも、届いた返信は読める）", () => {
    const html = renderToStaticMarkup(
      createElement(CoachReplyListView, {
        reading: false,
        emptyReason: "opted_out",
        items: [{ state: "delivered", replyDate: "2026-01-06", content: REPLY }],
      })
    );
    expect(html).toContain("あした、だれに、何を確かめますか。");
    expect(html).not.toContain(COACH_TERMS.listEmptyOptedOut);
  });

  it("作ってもらっているあいだは、これまでの返信の上に「読んでいます」を出す", () => {
    const html = renderToStaticMarkup(
      createElement(CoachReplyListView, {
        reading: true,
        items: [{ state: "delivered", replyDate: "2026-01-05", content: REPLY }],
      })
    );
    expect(html.indexOf(COACH_TERMS.reading)).toBeGreaterThan(-1);
    expect(html.indexOf(COACH_TERMS.reading)).toBeLessThan(html.indexOf("1/5"));
  });
});

describe("通信をする部品の、最初の描画", () => {
  it("完了の画面の部品は、返してよい人かを確かめ終えるまで、何も出さない（「読んでいます」も出さない）", () => {
    expect(renderToStaticMarkup(createElement(CoachReplyPanel, { token: "tok_synthetic" }))).toBe("");
  });

  it("保存の直後の画面（afterSave）でも、確かめ終えるまで、何も出さない", () => {
    expect(
      renderToStaticMarkup(createElement(CoachReplyPanel, { token: "tok_synthetic", className: "mb-8", afterSave: true }))
    ).toBe("");
  });

  it("一覧の部品は、出してよいと分かるまで、何も出さない", () => {
    expect(renderToStaticMarkup(createElement(CoachReplyList, { token: "tok_synthetic" }))).toBe("");
  });
});

// ── 完了の画面の枠の流れ（runCoachReplyPanel） ────────────────────────────────
// 通信は、作り物に差し替える（返事を、テストの側で 1 つずつ返す）。画面を離れた人の返信が作られなかった件
// （確かめる呼び出しの返事を待ってから、作る呼び出しを送っていた）の直しを、ここで固定する。

const NONE = { state: "none" } as const;
const DELIVERED = { state: "delivered", replyDate: "2026-01-06", content: REPLY } as const;
const PENDING = { state: "pending", replyDate: "2026-01-06" } as const;

/** 確かめる呼び出しの返事：返してよい人で、返信がまだ無い。 */
const ELIGIBLE: EnsureResult = { ok: true, enabled: true, view: NONE, willGenerate: true, reason: null };
/** 受け取らない設定の人（確かめる呼び出しでも、作る呼び出しでも、サーバーは同じ形を返す）。 */
const OPTED_OUT: EnsureResult = { ok: true, enabled: true, view: NONE, willGenerate: false, reason: "opted_out" };
/** 設計図が確認前の人。 */
const NO_PROFILE: EnsureResult = { ok: true, enabled: true, view: NONE, willGenerate: false, reason: "no_profile" };
/** 動いていない環境（スイッチ OFF・環境の設定が無い など）。 */
const DISABLED: EnsureResult = { ok: true, enabled: false, view: NONE, willGenerate: false, reason: null };
/** 返信がある（作る呼び出しで作られた／すでにあった）。 */
const WITH_REPLY: EnsureResult = { ok: true, enabled: true, view: DELIVERED, willGenerate: false, reason: null };
const WITH_PENDING: EnsureResult = { ok: true, enabled: true, view: PENDING, willGenerate: false, reason: null };
const FAILED: EnsureResult = { ok: false };

type Kind = "check" | "make";

/** 作り物の通信。送られた呼び出しを覚えておき、返事は、テストの側で返す。 */
function fakeRequests() {
  const calls: { kind: Kind; resolve: (r: EnsureResult) => void }[] = [];
  return {
    request: (check: boolean) =>
      new Promise<EnsureResult>((resolve) => {
        calls.push({ kind: check ? "check" : "make", resolve });
      }),
    /** 送られた呼び出しの種類（送られた順）。 */
    sent: (): Kind[] => calls.map((c) => c.kind),
    answer: (kind: Kind, result: EnsureResult) => {
      const call = calls.find((c) => c.kind === kind);
      if (!call) throw new Error(`${kind} の呼び出しは、送られていない`);
      call.resolve(result);
    },
  };
}

/** 並んでいる処理（返事を受け取ったあとの続き）を、先に進める。 */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function start(afterSave: boolean) {
  const net = fakeRequests();
  const shown: CoachPanelState[] = [];
  let cancelled = false;
  const done = runCoachReplyPanel({
    afterSave,
    request: net.request,
    isCancelled: () => cancelled,
    show: (s) => shown.push(s),
  });
  return {
    net,
    shown,
    done,
    phases: () => shown.map((s) => s.phase),
    leave: () => {
      cancelled = true;
    },
  };
}

describe("runCoachReplyPanel：記入済みの日の画面（afterSave: false。これまでと同じ流れ）", () => {
  it("まず確かめる。返事が来るまで、作る呼び出しを送らない・何も出さない", async () => {
    const p = start(false);
    await settle();
    expect(p.net.sent()).toEqual(["check"]);
    expect(p.shown).toEqual([]);
  });

  it("返してよい人で、返信がまだ無いときに、「読んでいます」を出して、作る呼び出しを送る。できたら、返信を出す", async () => {
    const p = start(false);
    await settle();
    p.net.answer("check", ELIGIBLE);
    await settle();
    expect(p.net.sent()).toEqual(["check", "make"]);
    expect(p.phases()).toEqual(["generating"]);
    p.net.answer("make", WITH_REPLY);
    await p.done;
    expect(p.shown).toEqual([{ phase: "generating" }, { phase: "shown", view: DELIVERED }]);
  });

  it("受け取らない設定の人・設計図が確認前の人・動いていない環境では、作る呼び出しを送らない・何も出さない", async () => {
    for (const answer of [OPTED_OUT, NO_PROFILE, DISABLED]) {
      const p = start(false);
      await settle();
      p.net.answer("check", answer);
      await p.done;
      expect(p.net.sent()).toEqual(["check"]);
      expect(p.shown).toEqual([{ phase: "hidden" }]);
    }
  });

  it("確かめられなかったときは、作る呼び出しを送らない・何も出さない", async () => {
    const p = start(false);
    await settle();
    p.net.answer("check", FAILED);
    await p.done;
    expect(p.net.sent()).toEqual(["check"]);
    expect(p.shown).toEqual([{ phase: "hidden" }]);
  });

  it("すでに返信があるときは、作る呼び出しを送らずに、その返信を出す", async () => {
    const p = start(false);
    await settle();
    p.net.answer("check", WITH_REPLY);
    await p.done;
    expect(p.net.sent()).toEqual(["check"]);
    expect(p.shown).toEqual([{ phase: "shown", view: DELIVERED }]);
  });

  it("作れなかったときは、その旨を出す", async () => {
    const p = start(false);
    await settle();
    p.net.answer("check", ELIGIBLE);
    await settle();
    p.net.answer("make", FAILED);
    await p.done;
    expect(p.phases()).toEqual(["generating", "failed"]);
  });
});

describe("runCoachReplyPanel：夕方の記入を保存した直後の画面（afterSave: true）", () => {
  it("確かめる呼び出しの返事を待たずに、作る呼び出しも送る（どちらも 1 回ずつ）", async () => {
    const p = start(true);
    await settle();
    // どちらの返事も、まだ来ていない。
    expect([...p.net.sent()].sort()).toEqual(["check", "make"]);
    // 返してよい人かが分かるまでは、何も出さない（「読んでいます」も出さない）。
    expect(p.shown).toEqual([]);
  });

  it("返事が来る前に画面を離れても、作る呼び出しは、すでに送られている。離れたあとは、表示を切り替えない", async () => {
    const p = start(true);
    await settle();
    p.leave();
    expect(p.net.sent()).toContain("make");
    p.net.answer("check", ELIGIBLE);
    p.net.answer("make", WITH_REPLY);
    await p.done;
    expect(p.shown).toEqual([]);
    // 作る呼び出しを、送り直してもいない。
    expect(p.net.sent().filter((k) => k === "make")).toHaveLength(1);
  });

  it("返してよい人で、返信がまだ無いと分かってから、「読んでいます」を出す。できたら、返信を出す", async () => {
    const p = start(true);
    await settle();
    p.net.answer("check", ELIGIBLE);
    await settle();
    expect(p.phases()).toEqual(["generating"]);
    p.net.answer("make", WITH_REPLY);
    await p.done;
    expect(p.shown).toEqual([{ phase: "generating" }, { phase: "shown", view: DELIVERED }]);
    // 作る呼び出しは、最初に送った 1 回だけ（確かめたあとに、もう 1 回送らない）。
    expect(p.net.sent().filter((k) => k === "make")).toHaveLength(1);
  });

  it("受け取らない設定の人・設計図が確認前の人・動いていない環境では、何も出さない（作る呼び出しの結果が何であっても）", async () => {
    for (const answer of [OPTED_OUT, NO_PROFILE, DISABLED]) {
      for (const made of [answer, FAILED]) {
        const p = start(true);
        await settle();
        p.net.answer("check", answer);
        p.net.answer("make", made);
        await p.done;
        await settle();
        // 「読んでいます」も「作れませんでした」も、出していない。
        expect(p.shown).toEqual([{ phase: "hidden" }]);
      }
    }
  });

  it("作る呼び出しの返事が、確かめる呼び出しの返事より先に来ても、出すものは変わらない", async () => {
    // 受け取らない設定の人：作る呼び出しが先に失敗しても、「作れませんでした」を出さない。
    const out = start(true);
    await settle();
    out.net.answer("make", FAILED);
    await settle();
    expect(out.shown).toEqual([]);
    out.net.answer("check", OPTED_OUT);
    await out.done;
    expect(out.shown).toEqual([{ phase: "hidden" }]);

    // 返してよい人：作る呼び出しが先に終わっていても、返信を出す。
    const ok = start(true);
    await settle();
    ok.net.answer("make", WITH_PENDING);
    await settle();
    expect(ok.shown).toEqual([]);
    ok.net.answer("check", ELIGIBLE);
    await ok.done;
    expect(ok.shown[ok.shown.length - 1]).toEqual({ phase: "shown", view: PENDING });
    expect(ok.phases()).not.toContain("failed");
  });

  it("すでに返信があるときは、その返信を出す", async () => {
    const p = start(true);
    await settle();
    p.net.answer("check", WITH_REPLY);
    p.net.answer("make", WITH_REPLY);
    await p.done;
    expect(p.shown).toEqual([{ phase: "shown", view: DELIVERED }]);
  });

  it("返してよい人で、作れなかったときは、その旨を出す", async () => {
    const p = start(true);
    await settle();
    p.net.answer("check", ELIGIBLE);
    await settle();
    p.net.answer("make", FAILED);
    await p.done;
    expect(p.phases()).toEqual(["generating", "failed"]);
  });

  it("確かめられなかったときは、「読んでいます」「作れませんでした」を出さない。返信が返ってきたときだけ、返信を出す", async () => {
    const made = start(true);
    await settle();
    made.net.answer("check", FAILED);
    await settle();
    expect(made.shown).toEqual([]);
    made.net.answer("make", WITH_REPLY);
    await made.done;
    expect(made.shown).toEqual([{ phase: "shown", view: DELIVERED }]);

    for (const result of [FAILED, OPTED_OUT, DISABLED]) {
      const p = start(true);
      await settle();
      p.net.answer("check", FAILED);
      p.net.answer("make", result);
      await p.done;
      expect(p.shown).toEqual([{ phase: "hidden" }]);
    }
  });
});

describe("coachReplyRequestInit：/api/coach-reply に送る内容", () => {
  it("確かめる呼び出しは、check: true を付ける（これまでと同じ内容）", () => {
    expect(coachReplyRequestInit("tok_synthetic", true)).toEqual({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "tok_synthetic", check: true }),
    });
  });

  it("作る呼び出しは、check を付けない。画面を離れても、ブラウザが取り消さないようにする（keepalive）", () => {
    const init = coachReplyRequestInit("tok_synthetic", false);
    expect(JSON.parse(String(init.body))).toEqual({ token: "tok_synthetic" });
    expect(init.keepalive).toBe(true);
    expect(init.method).toBe("POST");
  });
});

describe("入力画面（InputClient）での置き方", () => {
  // 保存の直後の画面は、入力の操作のあとにしか出ないので、この環境（DOM なし）では描けない。
  // 置き方（どちらの画面に afterSave を付けているか）を、コードを文字として読んで確かめる。
  const source = fs.readFileSync(
    path.resolve(__dirname, "../../app/p/[token]/input/InputClient.tsx"),
    "utf-8"
  );
  const panels = source.split("\n").filter((line) => line.includes("<CoachReplyPanel"));

  it("枠を置いているのは、記入済みの日の画面と、保存の直後の画面（夕方）の 2 か所", () => {
    expect(panels).toHaveLength(2);
  });

  it("保存の直後の画面（夕方）にだけ、afterSave を付けている", () => {
    const afterSave = panels.filter((line) => /\bafterSave\b/.test(line));
    expect(afterSave).toHaveLength(1);
    expect(afterSave[0]).toContain("useCoachReply && !isMorning &&");
    // 記入済みの日の画面は、これまでと同じ（まず確かめる）。
    const other = panels.filter((line) => !/\bafterSave\b/.test(line));
    expect(other[0].trim()).toBe('{useCoachReply && <CoachReplyPanel token={token} className="mb-8" />}');
  });
});
