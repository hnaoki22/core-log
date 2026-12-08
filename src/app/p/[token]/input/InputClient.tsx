"use client";

import { useRouter } from "next/navigation";
import { getTodayJST, getCurrentHourJST, isGracePeriod, MORNING_CLOSE_HOUR_JST } from "@/lib/date-utils";
import { getPlaceholderExample, type CustomExampleSet } from "@/lib/placeholder-examples";
import { useState, useEffect, useRef } from "react";
import { useFeatures } from "@/lib/use-features";
import { EnergyGlyph, ENERGY_COLORS, ENERGY_TINTS } from "@/components/EnergyGlyph";
import { StructuredInput } from "@/components/features/StructuredInput";
import { DoubleLoopPrompt } from "@/components/features/DoubleLoopPrompt";
import { useRuminationDetector, BreathingPrompt } from "@/components/features/RuminationTimerIntegration";
import { VoiceInputButton } from "@/components/features/VoiceInput";
import { DailyQuestionsBlock } from "@/components/features/DailyQuestionsBlock";
import { MissionContextCard } from "@/components/features/MissionContextCard";
import { CoachingProfileCard } from "@/components/features/CoachingProfileCard";
import { CoachPreviousQuestionCard, CoachReplyPanel } from "@/components/features/CoachReply";
import type { CoachingProfileCardData } from "@/lib/coaching-profile";
import type { PreviousCoachQuestion } from "@/lib/coach-reply";
import { missionTerms, type MissionContextItem } from "@/lib/mission-context";
import { entryTerms, entrySubheading } from "@/lib/entry-terms";
import { answersOnly } from "@/lib/daily-question-answers";

type TodayLog = {
  id: string;
  morningIntent: string;
  status: string;
};

type ParticipantBasic = {
  name: string;
  dojoPhase: string;
  weekNum?: number;
};

type StructuredInputState = {
  fact: string;
  observation: string;
  lesson: string;
};

const energyOptions = [
  { id: "excellent", label: "絶好調" },
  { id: "good", label: "良い" },
  { id: "okay", label: "まあまあ" },
  { id: "low", label: "低調" },
] as const;

export type InputPageInitialData = {
  participant: ParticipantBasic;
  todayLog: TodayLog | null;
  initialIsMorning: boolean;
  initialMorningClosed: boolean;
  initialAlreadyCompleted: boolean;
  // SSR で先読みしてフリッカーを抑えるための初期値
  initialFlags: Record<string, boolean>;
  initialKanNoKiPhase: {
    current_stage: string;
    weeks_elapsed: number;
    next_stage_hint: string | null;
  } | null;
  initialDailyQuestions: {
    enabled: boolean;
    morning: string[];
    evening: string[];
    // 夕方の問いのうち、後ろから何問が「あなたの問い」（設計図）か。未指定・0 = 全員共通の問いだけ。
    eveningPersonalCount?: number;
    axis: string;
    day: string;
  };
  // 問いの上に出す、本人の設計図の「毎朝の一文」（feature.coachingProfile）。
  // null・未指定 = 出さない（スイッチが OFF、または読めなかった）。
  initialCoachingProfile?: CoachingProfileCardData | null;
  // 問いの上に出す、前回の AIコーチの問い（feature.coachPreviousQuestion）。
  // null・未指定 = 出さない（出してよいかは、サーバーが決める。coach-previous-question.ts）。
  initialCoachQuestion?: PreviousCoachQuestion | null;
  // 問いの上に出す、本人の進行中のミッション（feature.missionOnInput）。
  // null = 出さない（スイッチが OFF、または読めなかった）。[] = 未設定（設定先への案内を出す）。
  initialMissions: MissionContextItem[] | null;
  // 「朝・夕の問い」を出している従来型の環境か（entry-terms.ts の isEntryQuestionEnv）。
  // true のとき、朝の記入の呼び名を「今日の行動」などに切り替える。未指定・false は元の文言。
  initialEntryQuestionEnv?: boolean;
};

interface Props {
  token: string;
  initialData: InputPageInitialData;
}

export default function InputPage({ token, initialData }: Props) {
  const router = useRouter();
  // フラグは SSR で先読みした initialFlags をシードとして使い、
  // クライアントの useFeatures が loaded になるまでは SSR 値を採用。
  // これで「最初は simple textarea → flags 読込後に structured に切替」
  // という1→3のフリッカーを抑える。
  const { isOn: isOnLive, loaded: featuresLoaded } = useFeatures();
  const isOn = (key: string): boolean => {
    if (featuresLoaded) return isOnLive(key);
    return initialData.initialFlags[key] === true;
  };

  const [participant, setParticipant] = useState<ParticipantBasic>(initialData.participant);
  const [step, setStep] = useState(1);
  const [morning, setMorning] = useState("");
  const [evening, setEvening] = useState("");
  const [energy, setEnergy] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  // Start null so the server-rendered HTML and the first client render are
  // identical (no date/time text). Filling it from `new Date()` during render
  // would print the server's UTC clock on the server and the browser's JST
  // clock on the client — a hydration mismatch that, across the morning UTC
  // date boundary (when the reminder mail is opened), diverges on the whole
  // date + weekday and can blank the page. We set it in the mount effect.
  const [now, setNow] = useState<Date | null>(null);
  const [todayLog, setTodayLog] = useState<TodayLog | null>(initialData.todayLog);
  const [isMorning, setIsMorning] = useState(initialData.initialIsMorning);
  const [morningClosed, setMorningClosed] = useState(initialData.initialMorningClosed);
  const [alreadyCompleted, setAlreadyCompleted] = useState(initialData.initialAlreadyCompleted);
  const [customExamples, setCustomExamples] = useState<CustomExampleSet[] | null>(null);
  const [showDoubleLoop, setShowDoubleLoop] = useState(true);
  const [structuredInput, setStructuredInput] = useState<StructuredInputState>({
    fact: "",
    observation: "",
    lesson: "",
  });
  // デイリークエスチョンも SSR で先読みした値を初期値に。
  // これがないと「シンプル入力 → 質問群に切替」のフリッカーが残る。
  const [dailyQuestions, setDailyQuestions] = useState<{
    morning: string[];
    evening: string[];
    eveningPersonalCount: number;
    axis: string;
    day: string;
  }>({
    morning: initialData.initialDailyQuestions.morning,
    evening: initialData.initialDailyQuestions.evening,
    eveningPersonalCount: initialData.initialDailyQuestions.eveningPersonalCount ?? 0,
    axis: initialData.initialDailyQuestions.axis,
    day: initialData.initialDailyQuestions.day,
  });
  const [dailyQuestionsEnabled, setDailyQuestionsEnabled] = useState(initialData.initialDailyQuestions.enabled);
  // 問いごとの答え。問いの欄は step 1 でだけ描画されるため、答えを欄の側で持つと、
  // 気分の画面（step 2）で「戻る」を押したときに入力欄が空に戻ってしまう。そのため答えは
  // この親で持つ。朝と夕を分けて持つのは、下の再取得で isMorning が朝→夕に切り替わる
  // ことがあり、朝の問いへの答えを夕の問いの欄に持ち越さないため。
  const [dailyAnswers, setDailyAnswers] = useState<{ morning: string[]; evening: string[] }>({
    morning: [],
    evening: [],
  });

  // 観の期(KAN のキー)関連 state — SSR で先読みした値を初期値に
  // null なら観の期外、オブジェクトなら観の期参加者
  const [kanNoKiPhase, setKanNoKiPhase] = useState<{
    current_stage: string;
    weeks_elapsed: number;
    next_stage_hint: string | null;
  } | null>(initialData.initialKanNoKiPhase);
  const [bodyIntent, setBodyIntent] = useState("");
  const [bodyCheck, setBodyCheck] = useState("");
  const eveningTextareaRef = useRef<HTMLTextAreaElement>(null);
  const morningTextareaRef = useRef<HTMLTextAreaElement>(null);

  const focusedAtRef = useRef<number | null>(null);
  const [completedDurationSec, setCompletedDurationSec] = useState<number | null>(null);
  const handleFocus = () => {
    if (focusedAtRef.current === null) {
      focusedAtRef.current = Date.now();
    }
  };

  const useStructured = isOn("tier-s.structuredInput");
  const useDoubleLoop = isOn("tier-s.doubleLoopPrompt");
  const useRumination = isOn("tier-e.ruminationTimer");
  const useDailyQuestions = isOn("feature.dailyQuestions");

  useEffect(() => {
    if (!useDailyQuestions) return;
    let cancelled = false;
    fetch(`/api/features/daily-questions?token=${encodeURIComponent(token)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.enabled) return;
        const morning: string[] = Array.isArray(data.morning) ? data.morning.filter((s: unknown) => typeof s === "string") : [];
        const evening: string[] = Array.isArray(data.evening) ? data.evening.filter((s: unknown) => typeof s === "string") : [];
        const axis: string = typeof data.axis === "string" ? data.axis : "";
        const day: string = typeof data.day === "string" ? data.day : "";
        const eveningPersonalCount: number =
          typeof data.eveningPersonalCount === "number" && data.eveningPersonalCount > 0
            ? Math.min(data.eveningPersonalCount, evening.length)
            : 0;
        if (morning.length > 0 || evening.length > 0) {
          setDailyQuestions({ morning, evening, eveningPersonalCount, axis, day });
          setDailyQuestionsEnabled(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [useDailyQuestions, token]);
  const useVoice = isOn("tier-e.voiceInput");
  // 進行中のミッションを問いの上に出す（Mission機能が ON のテナントだけ）。
  // 呼び名（ミッション／イシュー）は feature.missionLabelIssue で切り替える。
  const useMissionOnInput = isOn("feature.missionOnInput") && isOn("feature.mission");
  const missionTermsForInput = missionTerms(isOn("feature.missionLabelIssue"));
  // 朝・夕の記入の呼び名（entry-terms.ts）。「朝・夕の問い」を出している環境では、朝の記入を
  // 「今日の行動」と呼ぶ。サーバーが決めた値をそのまま使う（開いている間に呼び名が変わらないように）。
  const entryQuestionEnv = initialData.initialEntryQuestionEnv === true;
  const terms = entryTerms(entryQuestionEnv);
  // 夕方の記入のあとに、AIコーチの返信を出す（feature.coachReply。設計図のスイッチも ON の環境だけ）。
  // 出してよいか（設計図を確定しているか、受け取りを切っていないか）は、サーバーが決める。
  const useCoachReply = isOn("feature.coachReply") && isOn("feature.coachingProfile");

  const ruminationEveningState = useRuminationDetector(eveningTextareaRef, useRumination && !isMorning);
  const ruminationMorningState = useRuminationDetector(morningTextareaRef, useRumination && isMorning);

  const today = getTodayJST();

  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // 観の期の状態は SSR で先読み済み(initialData.initialKanNoKiPhase)。
  // クライアント側で再フェッチする必要はない(force-dynamic で毎回再描画される)。
  // setKanNoKiPhase は将来「観の期を途中で抜ける」UIで使うため、未使用警告だけ抑える。
  void setKanNoKiPhase;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/logs?token=${token}`);
        if (cancelled || !res.ok) return;
        const data = await res.json();
        if (data.participant) {
          setParticipant({
            name: data.participant.name,
            dojoPhase: data.participant.dojoPhase,
            weekNum: data.participant.weekNum,
          });
        }
        const logs = data.logs || [];
        const todayEntry = logs.find((log: TodayLog & { date: string }) => log.date === today);
        const hour = getCurrentHourJST();
        const inGracePeriod = isGracePeriod();
        if (todayEntry && todayEntry.morningIntent) {
          setTodayLog(todayEntry);
          if (todayEntry.status === "complete" || todayEntry.status === "fb_done") {
            setAlreadyCompleted(true);
          } else {
            setIsMorning(false);
          }
        } else if (hour >= MORNING_CLOSE_HOUR_JST || inGracePeriod) {
          setIsMorning(false);
          setMorningClosed(true);
        }
      } catch {}
    })();
    (async () => {
      try {
        const res = await fetch(`/api/placeholder-examples?token=${token}`);
        if (cancelled || !res.ok) return;
        const data = await res.json();
        if (data.examples && Array.isArray(data.examples) && data.examples.length > 0) {
          setCustomExamples(data.examples);
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [token, today]);

  const displayDate = now
    ? now.toLocaleDateString("ja-JP", {
        year: "numeric",
        month: "long",
        day: "numeric",
        weekday: "short",
      })
    : "";
  const displayTime = now
    ? now.toLocaleTimeString("ja-JP", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  if (alreadyCompleted) {
    return (
      <div className="min-h-screen bg-[#F5F0EB] flex items-center justify-center p-6">
        <div className="max-w-md mx-auto text-center animate-fade-up">
          <div className="w-16 h-16 bg-[#EFF5F1] border border-[#2D6A4F]/20 rounded-full flex items-center justify-center mx-auto mb-6">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#2D6A4F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12"/>
            </svg>
          </div>
          <h2 className="text-xl font-semibold text-[#1A1A2E] mb-2">今日の記入は完了済みです</h2>
          <p className="text-[#5B5560] text-sm mb-8">{terms.alreadyCompleted}</p>
          {useCoachReply && <CoachReplyPanel token={token} className="mb-8" />}
          <button
            onClick={() => router.push(`/p/${token}`)}
            className="btn-primary w-full py-3.5 text-sm"
          >
            ホームに戻る
          </button>
        </div>
      </div>
    );
  }

  const submitEntry = async () => {
    setIsSubmitting(true);
    setSubmitError("");

    let durationSec: number | null = null;
    if (focusedAtRef.current !== null) {
      const elapsed = Math.round((Date.now() - focusedAtRef.current) / 1000);
      if (elapsed >= 0 && elapsed <= 1800) {
        durationSec = elapsed;
      } else if (elapsed > 1800) {
        durationSec = 1800;
      }
    }

    try {
      let eveningText = evening;
      if (useStructured && !isMorning) {
        eveningText = `【事実】\n${structuredInput.fact}\n\n【観察】\n${structuredInput.observation}\n\n【教訓】\n${structuredInput.lesson}`;
      }

      let body: Record<string, unknown>;
      if (isMorning) {
        body = {
          type: "morning",
          token,
          participantName: participant.name,
          date: today,
          morningIntent: useStructured ? structuredInput.fact : morning,
          energy,
          dojoPhase: participant.dojoPhase || "守",
          weekNum: participant.weekNum || 1,
          morningDurationSec: durationSec,
        };
        if (kanNoKiPhase && bodyIntent.trim().length > 0) {
          body.bodyIntent = bodyIntent.trim();
        }
      } else if (morningClosed && !todayLog) {
        body = {
          type: "evening_only",
          token,
          participantName: participant.name,
          date: today,
          eveningInsight: eveningText,
          energy,
          dojoPhase: participant.dojoPhase || "守",
          weekNum: participant.weekNum || 1,
          eveningDurationSec: durationSec,
        };
        if (kanNoKiPhase && bodyCheck.trim().length > 0) {
          body.bodyCheck = bodyCheck.trim();
        }
      } else {
        body = {
          type: "evening",
          token,
          pageId: todayLog?.id || "",
          eveningInsight: eveningText,
          energy,
          eveningDurationSec: durationSec,
        };
        if (kanNoKiPhase && bodyCheck.trim().length > 0) {
          body.bodyCheck = bodyCheck.trim();
        }
      }

      const res = await fetch("/api/entry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        setCompletedDurationSec(durationSec);
        setCompleted(true);
      } else {
        const data = await res.json();
        setSubmitError(data.error || "保存に失敗しました");
      }
    } catch {
      setSubmitError("通信エラーが発生しました");
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatDurationJP = (sec: number | null): string | null => {
    if (sec === null || sec < 5) return null;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m === 0) return `${s} 秒`;
    if (s === 0) return `${m} 分`;
    return `${m} 分 ${s} 秒`;
  };

  const handleNext = () => {
    if (step === 1) {
      if (isMorning) {
        if (useStructured && !structuredInput.fact) return;
        if (!useStructured && !morning) return;
      } else {
        if (useStructured && !structuredInput.lesson) return;
        if (!useStructured && !evening) return;
      }
    }
    if (step === 2 && !energy) return;
    if (step === 2) {
      submitEntry();
    } else {
      setStep(step + 1);
    }
  };

  const isStep1Complete = (): boolean => {
    if (isMorning) {
      return useStructured ? !!structuredInput.fact : !!morning;
    } else {
      return useStructured ? !!structuredInput.lesson : !!evening;
    }
  };

  if (completed) {
    const durationLabel = formatDurationJP(completedDurationSec);
    return (
      <div className="min-h-screen bg-[#F5F0EB] flex items-center justify-center p-6">
        <div className="max-w-md mx-auto text-center animate-scale-in">
          <div className="w-16 h-16 bg-[#EFF5F1] border border-[#2D6A4F]/20 rounded-full flex items-center justify-center mx-auto mb-6">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#2D6A4F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12"/>
            </svg>
          </div>
          <h2 className="text-xl font-semibold text-[#1A1A2E] mb-2">記入完了</h2>
          <p className="text-[#5B5560] text-sm mb-4">
            {isMorning ? terms.morningDone : terms.eveningDone}
          </p>
          {durationLabel && (
            <p className="text-[#8B8489] text-xs mb-8 font-light">
              {isMorning ? terms.morningEntryName : terms.eveningEntryName}を <span className="text-[#1A1A2E] font-medium">{durationLabel}</span> で書きました
            </p>
          )}
          {!durationLabel && <div className="mb-8" />}
          {/* 夕方の記入を保存した直後。確かめる呼び出しの返事を待たずに、作る呼び出しも送る（afterSave）。 */}
          {useCoachReply && !isMorning && <CoachReplyPanel token={token} className="mb-8" afterSave />}
          <button
            onClick={() => router.push(`/p/${token}`)}
            className="btn-primary w-full py-3.5 text-sm"
          >
            ホームに戻る
          </button>
        </div>
      </div>
    );
  }

  // この回（朝／夕）に問いを出しているか。下の「問いの欄を出すか」の判定と同じ値を使う。
  const questionsShown =
    dailyQuestionsEnabled &&
    (isMorning ? dailyQuestions.morning.length : dailyQuestions.evening.length) > 0;
  // 小見出しは、問いを出している回には出さない（問いそのものが促しになるため）。
  const subheading = entrySubheading(isMorning, questionsShown);

  return (
    <div className="min-h-screen bg-[#F5F0EB] pb-32">
      <div className="gradient-header text-white px-6 pt-12 pb-6">
        <div className="max-w-md mx-auto relative z-10">
          <button
            onClick={() => router.push(`/p/${token}`)}
            className="text-indigo-200 hover:text-white text-sm mb-4 flex items-center gap-1 transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6"/>
            </svg>
            戻る
          </button>
          <h1 className="text-xl font-semibold tracking-tight">
            {isMorning ? terms.morningHeading : terms.eveningHeading}
          </h1>
          {subheading !== null && (
            <p className="text-indigo-200 text-sm mt-1.5 font-light">
              {subheading}
            </p>
          )}
          <div className="flex items-center gap-3 mt-3 text-xs text-indigo-300">
            <span>{displayDate}</span>
            <span className="text-indigo-400/50">|</span>
            <span>{displayTime}</span>
          </div>
        </div>
      </div>

      <div className="max-w-md mx-auto px-5 pt-6 animate-fade-up">
        {/* 観の期(KAN のキー)バナー — 観の期参加者にのみ表示 */}
        {kanNoKiPhase && (
          <div className="mb-5 bg-stone-50 border border-stone-200 rounded-2xl p-4">
            <div className="flex items-baseline justify-between mb-1">
              <div className="text-xs uppercase tracking-wider text-stone-500">観の期(KAN のキー)</div>
              <div className="text-xs text-stone-500">Week {kanNoKiPhase.weeks_elapsed}</div>
            </div>
            <p className="text-sm text-stone-700 leading-relaxed">
              {kanNoKiPhase.next_stage_hint ?? "今は、観の素材を貯める段階です。書き続けてください。"}
            </p>
            <p className="text-[11px] text-stone-400 mt-2">
              装置は、観た事をお返しするだけです。解釈・診断・処方箋を出しません。
            </p>
          </div>
        )}

        {step === 1 && useDoubleLoop && isMorning && showDoubleLoop && (
          <DoubleLoopPrompt
            token={token}
            isVisible={showDoubleLoop}
            onDismiss={() => setShowDoubleLoop(false)}
          />
        )}

        <div className="flex gap-2 mb-8">
          <div className={`flex-1 h-1 rounded-full transition-colors duration-300 ${
            step >= 1 ? "bg-[#1A1A2E]" : "bg-[#E5DCD0]"
          }`}></div>
          <div className={`flex-1 h-1 rounded-full transition-colors duration-300 ${
            step >= 2 ? "bg-[#1A1A2E]" : "bg-[#E5DCD0]"
          }`}></div>
        </div>

        {step === 1 && (
          <div className="space-y-4">
            {useMissionOnInput && initialData.initialMissions !== null && (
              <MissionContextCard
                missions={initialData.initialMissions}
                terms={missionTermsForInput}
                missionPageHref={`/p/${token}/mission`}
              />
            )}

            {isOn("feature.coachingProfile") && initialData.initialCoachingProfile != null && (
              <CoachingProfileCard
                data={initialData.initialCoachingProfile}
                profilePageHref={`/p/${token}/blueprint`}
              />
            )}

            {/* 前回の AIコーチの問い（朝・夕とも。次の返信が届くまで）。出してよいかは、サーバーが決めて渡す。 */}
            {isOn("feature.coachPreviousQuestion") && initialData.initialCoachQuestion != null && (
              <CoachPreviousQuestionCard
                question={initialData.initialCoachQuestion}
                feedbackPageHref={`/p/${token}/feedback`}
              />
            )}

            {!isMorning && todayLog && (
              <div className="bg-[#F2F2F7] border border-indigo-100 p-4 rounded-2xl">
                <p className="text-[10px] text-[#4D4D6D] font-medium tracking-wide uppercase mb-1">{terms.morningRecapLabel}</p>
                {/* 問いへの答えは「Q1: 問い / A1: 答え」の形で保存されている。問いを出している環境の
                    再掲では、答えだけを見せる（その形でない文は、元の文のまま出る）。 */}
                {entryQuestionEnv ? (
                  <p className="text-sm text-[#1A1A2E] leading-relaxed whitespace-pre-line">{answersOnly(todayLog.morningIntent)}</p>
                ) : (
                  <p className="text-sm text-[#1A1A2E] leading-relaxed">{todayLog.morningIntent}</p>
                )}
              </div>
            )}

            {questionsShown ? (
              <>
                {dailyQuestions.axis && (
                  <p className="text-xs text-[#8B8489] mb-3 tracking-wide">
                    今日の軸 ── <span className="text-[#1A1A2E] font-medium">{dailyQuestions.axis}</span>
                  </p>
                )}
                <DailyQuestionsBlock
                  questions={isMorning ? dailyQuestions.morning : dailyQuestions.evening}
                  answers={isMorning ? dailyAnswers.morning : dailyAnswers.evening}
                  onAnswersChange={(nextAnswers, combined) => {
                    if (isMorning) {
                      setDailyAnswers((prev) => ({ ...prev, morning: nextAnswers }));
                      setMorning(combined);
                    } else {
                      setDailyAnswers((prev) => ({ ...prev, evening: nextAnswers }));
                      setEvening(combined);
                    }
                  }}
                  onFirstFocus={handleFocus}
                  voiceEnabled={useVoice}
                  personalCount={isMorning ? 0 : dailyQuestions.eveningPersonalCount}
                />
              </>
            ) : useStructured ? (
              <StructuredInput
                value={structuredInput}
                onChange={setStructuredInput}
                isMorning={isMorning}
                onFirstFocus={handleFocus}
              />
            ) : (
              <div className="space-y-4">
                <div className="relative">
                  <textarea
                    ref={isMorning ? morningTextareaRef : eveningTextareaRef}
                    value={isMorning ? morning : evening}
                    onChange={(e) => (isMorning ? setMorning(e.target.value) : setEvening(e.target.value))}
                    onFocus={handleFocus}
                    placeholder={getPlaceholderExample({
                      token,
                      dojoPhase: participant.dojoPhase,
                      date: today,
                      type: isMorning ? "morning" : "evening",
                      customExamples,
                    })}
                    className="input-field min-h-[200px] resize-none leading-relaxed pr-12"
                  />
                  {useVoice && (
                    <div className="absolute bottom-3 right-3">
                      <VoiceInputButton
                        onTextReceived={(text) => {
                          if (isMorning) {
                            setMorning((prev) => (prev ? prev + "\n" + text : text));
                          } else {
                            setEvening((prev) => (prev ? prev + "\n" + text : text));
                          }
                        }}
                      />
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-[#C9BDAE] text-right">
                  {(isMorning ? morning : evening).length} 文字
                </p>
              </div>
            )}

            {useRumination && isMorning && ruminationMorningState.showBreathingPrompt && (
              <BreathingPrompt onDismiss={ruminationMorningState.handleDismiss} />
            )}
            {useRumination && !isMorning && ruminationEveningState.showBreathingPrompt && (
              <BreathingPrompt onDismiss={ruminationEveningState.handleDismiss} />
            )}

            {/* 観の期 ── 身体への参照欄(任意)。空欄でも送信可 */}
            {kanNoKiPhase && isMorning && (
              <div className="mt-4 pt-4 border-t border-stone-100">
                <label className="text-[11px] text-stone-500 tracking-wide block mb-2">
                  今日、身体で気をつけたいこと(任意)
                </label>
                <textarea
                  value={bodyIntent}
                  onChange={(e) => setBodyIntent(e.target.value)}
                  placeholder="空欄のままでも記入できます。お気づきがあれば添えてください。"
                  className="input-field min-h-[64px] resize-none text-sm leading-relaxed"
                />
              </div>
            )}
            {kanNoKiPhase && !isMorning && (
              <div className="mt-4 pt-4 border-t border-stone-100">
                <label className="text-[11px] text-stone-500 tracking-wide block mb-2">
                  身体は今、どう感じていますか(任意)
                </label>
                <textarea
                  value={bodyCheck}
                  onChange={(e) => setBodyCheck(e.target.value)}
                  placeholder="空欄のままでも記入できます。お気づきがあれば添えてください。"
                  className="input-field min-h-[64px] resize-none text-sm leading-relaxed"
                />
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <p className="text-[#1A1A2E] font-medium text-sm mb-2">今日のエネルギーレベルは？</p>
            <div className="grid grid-cols-2 gap-3">
              {energyOptions.map((option) => (
                <button
                  key={option.id}
                  onClick={() => setEnergy(option.id)}
                  style={
                    energy === option.id
                      ? { borderColor: ENERGY_COLORS[option.id], backgroundColor: ENERGY_TINTS[option.id] }
                      : undefined
                  }
                  className={`p-4 rounded-xl border-2 transition-all duration-200 ${
                    energy === option.id
                      ? "shadow-sm"
                      : "border-[#E5DCD0] bg-white hover:border-[#C9BDAE]"
                  }`}
                >
                  <div className="flex justify-center mb-2"><EnergyGlyph level={option.id} size={30} /></div>
                  <div className="text-sm font-medium text-[#1A1A2E]">{option.label}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-8 space-y-3">
          {submitError && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-center">
              <p className="text-red-600 text-sm">{submitError}</p>
            </div>
          )}
          <button
            onClick={handleNext}
            disabled={
              isSubmitting ||
              (step === 1 && !isStep1Complete()) ||
              (step === 2 && !energy)
            }
            className="btn-primary w-full py-3.5 text-sm"
          >
            {isSubmitting ? "保存中..." : step === 1 ? "次へ" : "記入を完了する"}
          </button>
          {step === 2 && (
            <button
              onClick={() => setStep(1)}
              className="btn-secondary w-full py-3.5 text-sm"
            >
              戻る
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
