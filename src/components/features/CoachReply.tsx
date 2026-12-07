"use client";

// 「AIコーチの返信」を、本人の画面に出す部品（feature.coachReply）。
//
// - CoachReplyCard   : 1 件の返信（表示だけ）。届いた返信は文を、確認待ちは案内だけを出す。
// - CoachPreviousQuestionCard : 入力画面の問いの上に置く、前回の問い（表示だけ。feature.coachPreviousQuestion）。
// - CoachReplyPanel  : 記入の完了の画面に置く。その日の記入への返信を出す。まだ無ければ、作ってもらう。
// - CoachReplyList   : 「FB」のタブに置く。これまでの返信の一覧。開いたときに、
//                      まだ返信の無い記入（今日か前日）があれば、作ってもらう。
//
// 出す・出さないは、置く側がスイッチで決める。そのうえで、サーバーの応答で決まる：
// - API が enabled:false を返したとき（スイッチ OFF・止める設定・商品モード・環境の設定が無い）は、何も出さない。
// - 「AIコーチが読んでいます」と出すのは、サーバーが「返してよい人で、返信がまだ無い」と答えたときだけ
//   （作らずに確かめる呼び出しの返事で決める）。受け取らない設定の人や、設計図が確認前の人の画面に、
//   AI が記入を読んでいるかのような表示を出さない。
// - 夕方の記入を保存した直後の画面（CoachReplyPanel の afterSave）だけは、確かめる呼び出しの返事を待たずに、
//   作る呼び出しも送る（返事の前に画面を離れても、返信が作られるように。流れは runCoachReplyPanel）。
//   作ってよいかは、サーバーが決める。表示の決まりは、上と同じ。
// 文言は coach-reply.ts の COACH_TERMS。

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { COACH_TERMS, formatReplyDate, type CoachReplyView, type PreviousCoachQuestion } from "@/lib/coach-reply";

type Shown = Exclude<CoachReplyView, { state: "none" }>;

function CoachBadge() {
  return (
    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#EFF5F1] text-[#2D6A4F]">
      {COACH_TERMS.name}
    </span>
  );
}

/** 1 件の返信。届いた返信は文を出す。確認待ちは、案内だけを出す（文は、サーバーからも届かない）。 */
export function CoachReplyCard({ view }: { view: Shown }) {
  return (
    <div className="bg-white border border-[#EFE8DD] p-4 rounded-2xl text-left">
      <div className="flex items-center justify-between gap-2 mb-2">
        <CoachBadge />
        <p className="text-[11px] text-[#8B8489]">
          {formatReplyDate(view.replyDate)}
          {COACH_TERMS.replyDateSuffix}
        </p>
      </div>
      {view.state === "delivered" ? (
        <p className="text-sm text-[#2C2C4A] leading-relaxed whitespace-pre-wrap break-words">{view.content}</p>
      ) : (
        <p className="text-xs text-[#5B5560] leading-relaxed">{COACH_TERMS.pending}</p>
      )}
    </div>
  );
}

/**
 * 前回の AIコーチの問い（入力画面の問いの上。feature.coachPreviousQuestion）。表示だけ・API は呼ばない。
 * 出してよいかは、サーバーが決めて渡す（coach-previous-question.ts）。届いた返信の、最後の段落だけを出す。
 */
export function CoachPreviousQuestionCard({
  question,
  feedbackPageHref,
}: {
  question: PreviousCoachQuestion;
  /** 「FB」のタブ（/p/<token>/feedback）の URL。返信の全文を読む先。 */
  feedbackPageHref: string;
}) {
  return (
    <div className="bg-white border border-[#EFE8DD] p-4 rounded-2xl text-left">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-1.5">
        <p className="text-[10px] text-[#8B8489] font-medium tracking-wide">{COACH_TERMS.previousQuestionLabel}</p>
        <p className="text-[10px] text-[#8B8489] whitespace-nowrap">
          {COACH_TERMS.previousQuestionFrom(formatReplyDate(question.replyDate))}
        </p>
      </div>
      <p className="text-sm text-[#2C2C4A] leading-relaxed whitespace-pre-wrap break-words">{question.text}</p>
      <Link
        href={feedbackPageHref}
        className="inline-block mt-2 text-[11px] font-medium text-[#1A1A2E] underline underline-offset-2"
      >
        {COACH_TERMS.previousQuestionLink}
      </Link>
    </div>
  );
}

/** 作ってもらっているあいだの表示。 */
export function CoachReplyReading() {
  return (
    <div className="bg-white border border-dashed border-[#E5DCD0] p-4 rounded-2xl text-left">
      <div className="mb-2">
        <CoachBadge />
      </div>
      <p className="text-xs text-[#5B5560] leading-relaxed animate-pulse">{COACH_TERMS.reading}</p>
    </div>
  );
}

/** 作れなかったときの表示。 */
export function CoachReplyFailed({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="bg-white border border-dashed border-[#E5DCD0] p-4 rounded-2xl text-left">
      <div className="mb-2">
        <CoachBadge />
      </div>
      <p className="text-xs text-[#5B5560] leading-relaxed">{COACH_TERMS.failed}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-2 text-xs font-medium text-[#1A1A2E] underline underline-offset-2"
        >
          {COACH_TERMS.retry}
        </button>
      )}
    </div>
  );
}

/** 一覧が空のときの案内を出し分けるための、本人の状態。 */
export type CoachEmptyReason = "no_profile" | "opted_out" | null;

/** /api/coach-reply（POST）の応答を、画面で使う形にしたもの。ok: false = 通信できなかった・サーバーが失敗を返した。 */
export type EnsureResult =
  | {
      ok: true;
      enabled: boolean;
      view: CoachReplyView;
      /** 確かめるだけの呼び出しで、このあと作ることになるか。 */
      willGenerate: boolean;
      reason: CoachEmptyReason;
    }
  | { ok: false };

/**
 * /api/coach-reply（POST）に送る内容。
 * check: true = 確かめるだけ（サーバーは作らない。AI を呼ばない）。
 * check: false = 返信がまだ無ければ、作ってもらう。この呼び出しは、送ったあとに画面を離れても
 * （ページを閉じる・ほかのページへ移る）、ブラウザが取り消さないようにする（keepalive）。
 */
export function coachReplyRequestInit(token: string, check: boolean): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(check ? { token, check: true } : { token }),
    ...(check ? {} : { keepalive: true }),
  };
}

async function requestCoachReply(token: string, check: boolean): Promise<EnsureResult> {
  try {
    const res = await fetch("/api/coach-reply", coachReplyRequestInit(token, check));
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as {
      enabled?: boolean;
      view?: CoachReplyView;
      willGenerate?: boolean;
      reason?: string | null;
    };
    if (!data.view) return { ok: false };
    return {
      ok: true,
      enabled: data.enabled === true,
      view: data.view,
      willGenerate: data.willGenerate === true,
      reason: data.reason === "no_profile" || data.reason === "opted_out" ? data.reason : null,
    };
  } catch {
    return { ok: false };
  }
}

export type CoachPanelState =
  /** 返してよい人かを、確かめているあいだ。何も出さない。 */
  | { phase: "checking" }
  /** 返してよい人で、返信を作ってもらっているあいだ。 */
  | { phase: "generating" }
  | { phase: "shown"; view: Shown }
  | { phase: "failed" }
  | { phase: "hidden" };

/** 作る呼び出しの結果から、出すものを決める。 */
function panelStateAfterMake(made: EnsureResult): CoachPanelState {
  if (!made.ok) return { phase: "failed" };
  if (made.enabled && made.view.state !== "none") return { phase: "shown", view: made.view };
  return { phase: "hidden" };
}

/**
 * 完了の画面の枠（CoachReplyPanel）の流れ。通信と、表示の切り替えは、引数で受け取る
 * （DOM なしで確かめられるように。テスト: CoachReply.test.tsx）。
 *
 * afterSave: false ＝ まず確かめる。返してよい人（設計図を確定していて、受け取らない設定にしていない人）で、
 *   返信がまだ無いときにだけ、作る呼び出しを送る。
 * afterSave: true ＝ 夕方の記入を保存した直後の画面。確かめる呼び出しの返事を待たずに、作る呼び出しも送る。
 *   返事を待ってから送る作りでは、返事が来る前に画面を離れた人の返信が、作られなかった（作る呼び出しが、
 *   送られないままになる）。先に送っておけば、画面を離れても、サーバーが返信を作る（本人は「FB」のタブで読める）。
 *   - 作ってよいかは、これまでと同じく、サーバーが決める（ensureCoachReply。受け取らない設定の人・
 *     設計図が確認前の人の記入では、AI を呼ばない）。
 *   - 「AIコーチが読んでいます」「作れませんでした」と出すのは、これまでと同じく、確かめる呼び出しが
 *     「返してよい人で、返信がまだ無い」と答えたときだけ。答えが来るまでは、何も出さない。
 */
export async function runCoachReplyPanel(args: {
  afterSave: boolean;
  /** check: true = 確かめるだけの呼び出し。false = 作る呼び出し。失敗は { ok: false } で返す（例外にしない）。 */
  request: (check: boolean) => Promise<EnsureResult>;
  /** 画面を離れたか。離れたあとは、表示を切り替えない。 */
  isCancelled: () => boolean;
  show: (state: CoachPanelState) => void;
}): Promise<void> {
  const { afterSave, request, isCancelled, show } = args;
  // 保存の直後は、確かめる呼び出しの返事を待たずに、作る呼び出しを送っておく（結果は、下で受け取る）。
  const making = afterSave ? request(false) : null;

  const checked = await request(true);
  if (isCancelled()) return;

  if (!checked.ok) {
    // 確かめられなかった（返してよい人かどうかが、分からない）。「読んでいます」「作れませんでした」は出さない。
    // 作る呼び出しを送ってあるときは、返信が返ってきたときにだけ、その返信を出す。
    if (making === null) {
      show({ phase: "hidden" });
      return;
    }
    const after = panelStateAfterMake(await making);
    if (isCancelled()) return;
    show(after.phase === "shown" ? after : { phase: "hidden" });
    return;
  }
  if (!checked.enabled) {
    show({ phase: "hidden" });
    return;
  }
  if (checked.view.state !== "none") {
    show({ phase: "shown", view: checked.view });
    return;
  }
  if (!checked.willGenerate) {
    show({ phase: "hidden" });
    return;
  }

  // 返してよい人で、返信がまだ無い。
  show({ phase: "generating" });
  const made = await (making ?? request(false));
  if (isCancelled()) return;
  show(panelStateAfterMake(made));
}

/**
 * 完了の画面に置く。その日の記入への返信を出す。まだ無ければ、作ってもらう。
 *
 * 確かめるだけの呼び出しをし、返してよい人（設計図を確定していて、受け取らない設定にしていない人）で、
 * 返信がまだ無いときにだけ「AIコーチが読んでいます」と出して、作ってもらう。受け取らない設定の人や、
 * 設計図が確認前の人の画面には、確かめているあいだも、何も出さない。流れは runCoachReplyPanel。
 */
export function CoachReplyPanel({
  token,
  className,
  afterSave = false,
}: {
  token: string;
  /** 出すものがあるときにだけ付ける、外側の余白など（何も出さないときに、空の余白を残さない）。 */
  className?: string;
  /**
   * 夕方の記入を保存した直後の画面で true にする。確かめる呼び出しの返事を待たずに、作る呼び出しも送る
   * （返事の前に画面を離れても、返信が作られるように）。出すものの決まりは、false のときと同じ。
   */
  afterSave?: boolean;
}) {
  const [state, setState] = useState<CoachPanelState>({ phase: "checking" });

  useEffect(() => {
    let cancelled = false;
    void runCoachReplyPanel({
      afterSave,
      request: (check) => requestCoachReply(token, check),
      isCancelled: () => cancelled,
      show: setState,
    });
    return () => {
      cancelled = true;
    };
  }, [token, afterSave]);

  // 「作れませんでした」のあとの「もう一度」。作る呼び出しを、送り直す。
  const retry = useCallback(async () => {
    setState({ phase: "generating" });
    setState(panelStateAfterMake(await requestCoachReply(token, false)));
  }, [token]);

  let content: JSX.Element | null = null;
  if (state.phase === "generating") content = <CoachReplyReading />;
  else if (state.phase === "failed") content = <CoachReplyFailed onRetry={() => void retry()} />;
  else if (state.phase === "shown") content = <CoachReplyCard view={state.view} />;
  if (content === null) return null;
  return className ? <div className={className}>{content}</div> : content;
}

type ListState =
  | { phase: "loading" }
  | { phase: "done"; enabled: boolean; items: Shown[] }
  | { phase: "failed" };

async function fetchCoachReplies(token: string): Promise<ListState> {
  try {
    const res = await fetch(`/api/coach-reply?token=${encodeURIComponent(token)}`);
    if (!res.ok) return { phase: "failed" };
    const data = (await res.json()) as { enabled?: boolean; items?: CoachReplyView[] };
    const items = (data.items ?? []).filter((v): v is Shown => v.state !== "none");
    return { phase: "done", enabled: data.enabled === true, items };
  } catch {
    return { phase: "failed" };
  }
}

/** 一覧が空のときの案内。本人の状態に合わせる（届かない人に「届きます」と出さない）。 */
function emptyText(reason: CoachEmptyReason): string {
  if (reason === "no_profile") return COACH_TERMS.listEmptyNoProfile;
  if (reason === "opted_out") return COACH_TERMS.listEmptyOptedOut;
  return COACH_TERMS.listEmpty;
}

/** 一覧の見出しと中身（表示だけ）。 */
export function CoachReplyListView({
  items,
  reading,
  emptyReason = null,
}: {
  items: Shown[];
  /** 返信を作ってもらっているあいだ。 */
  reading: boolean;
  emptyReason?: CoachEmptyReason;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-xs font-semibold text-[#5B5560] tracking-wide">{COACH_TERMS.listHeading}</h2>
      {reading && <CoachReplyReading />}
      {items.length === 0 && !reading ? (
        <p className="text-xs text-[#8B8489] leading-relaxed">{emptyText(emptyReason)}</p>
      ) : (
        items.map((view) => <CoachReplyCard key={`${view.replyDate}-${view.state}`} view={view} />)
      )}
    </section>
  );
}

/**
 * 「FB」のタブに置く。これまでの返信の一覧を出す。
 * 開いたときに、まだ返信の無い記入（今日か前日）があれば作ってもらい、できたら一覧を読み直す。
 * 作ってもらうのは、返してよい人だけ（完了の画面の部品と同じく、先に確かめる）。
 */
export function CoachReplyList({
  token,
  className,
}: {
  token: string;
  /** 出すものがあるときにだけ付ける、外側の余白など（何も出さないときに、空の余白を残さない）。 */
  className?: string;
}) {
  const [list, setList] = useState<ListState>({ phase: "loading" });
  const [reading, setReading] = useState(false);
  const [emptyReason, setEmptyReason] = useState<CoachEmptyReason>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const first = await fetchCoachReplies(token);
      if (cancelled) return;
      setList(first);
      if (first.phase !== "done" || !first.enabled) return;

      const checked = await requestCoachReply(token, true);
      if (cancelled || !checked.ok) return;
      setEmptyReason(checked.reason);
      if (!checked.willGenerate) return;

      setReading(true);
      const made = await requestCoachReply(token, false);
      if (cancelled) return;
      if (made.ok && made.view.state !== "none") {
        const again = await fetchCoachReplies(token);
        if (cancelled) return;
        if (again.phase === "done") setList(again);
      }
      setReading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (list.phase !== "done" || !list.enabled) return null;
  const view = <CoachReplyListView items={list.items} reading={reading} emptyReason={emptyReason} />;
  return className ? <div className={className}>{view}</div> : view;
}
