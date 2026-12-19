"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";

import AuthModal from "@/app/components/auth-modal";
import { supabase } from "@/lib/supabase";
import {
  PreferredLanguage,
  TranslationKey,
  translate,
} from "@/lib/translations";

const LANGUAGE_OPTIONS: {
  value: PreferredLanguage;
  label: string;
}[] = [
  { value: "en", label: "English" },
  { value: "roman_urdu", label: "Roman Urdu" },
  { value: "ur", label: "اردو" },
];

const LANGUAGE_STORAGE_KEY = "haqsathi.preferred_language";

function isPreferredLanguage(value: unknown): value is PreferredLanguage {
  return value === "en" || value === "roman_urdu" || value === "ur";
}

type ProfileForm = {
  age: string;
  gender: string;
  province: string;
  education_level: string;
  monthly_income_pkr: string;
  marks_pct: string;
  occupation: string;
  isStudent: boolean;
  disability: boolean;
  orphan: boolean;
  motherChild: boolean;
  schoolKids: boolean;
  businessIdea: boolean;
};

type BooleanProfileKey = Pick<
  ProfileForm,
  "isStudent" | "disability" | "orphan" | "motherChild" | "schoolKids" | "businessIdea"
> extends Record<infer Key, boolean>
  ? Key
  : never;

type UserProfile = {
  age?: number;
  gender?: string;
  province?: string;
  education_level?: string;
  monthly_income_pkr?: number;
  marks_pct?: number;
  occupation?: string;
  flags: Record<string, boolean>;
};

type UserProfileRow = {
  age: number | null;
  gender: string | null;
  province: string | null;
  education_level: string | null;
  monthly_income_pkr: number | null;
  marks_pct: number | null;
  occupation: string | null;
  flags: Record<string, boolean>;
  preferred_language: string;
  is_admin: boolean;
};

type Scheme = {
  id: string;
  name: string;
  category: string;
  province: string;
  education_levels: string[];
  gender: string;
  min_age: number | null;
  max_age: number | null;
  max_income_pkr: number | null;
  min_marks_pct: number | null;
  required_flags: string[];
  documents: string[];
  description_en: string;
  description_urdu: string;
  official_url: string;
  deadline_status: string;
};

type SchemeMatch = {
  scheme: Scheme;
  score: number;
  passed_criteria: string[];
  failed_criteria: string[];
};

type SavedSchemeRow = {
  scheme_id: string;
  match_score: number;
  match_snapshot: unknown;
};

type DocumentTip = {
  document: string;
  tip_roman_urdu: string;
};

type AnalyzeResponse = {
  profile: UserProfile;
  matches: SchemeMatch[];
  documents: DocumentTip[];
  data_source: "csv" | "supabase";
};

type ChatResponse = {
  reply: string;
};

type ChatMessage = {
  role: "assistant" | "user";
  content: string;
};

type SpeechResultEvent = {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
};

type SpeechRecognizer = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognizerConstructor = new () => SpeechRecognizer;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognizerConstructor;
    webkitSpeechRecognition?: SpeechRecognizerConstructor;
  }
}

const EMPTY_PROFILE: ProfileForm = {
  age: "",
  gender: "",
  province: "",
  education_level: "",
  monthly_income_pkr: "",
  marks_pct: "",
  occupation: "",
  isStudent: false,
  disability: false,
  orphan: false,
  motherChild: false,
  schoolKids: false,
  businessIdea: false,
};

const DEMO_PROFILE: ProfileForm = {
  age: "22",
  gender: "female",
  province: "Punjab",
  education_level: "undergraduate",
  monthly_income_pkr: "35000",
  marks_pct: "78",
  occupation: "Student",
  isStudent: true,
  disability: false,
  orphan: false,
  motherChild: false,
  schoolKids: false,
  businessIdea: true,
};

const DEMO_MESSAGE =
  "Main Punjab mein university ki student hoon, enrolled in a participating institution, aur I have financial need.";

const CATEGORY_FILTERS = [
  "All",
  "Scholarship",
  "Social Protection",
  "Health",
  "Loan",
  "Agriculture",
  "Disability",
] as const;

type SchemeFilter = (typeof CATEGORY_FILTERS)[number] | "Saved";

const CATEGORY_LABELS: Record<string, string> = {
  scholarship: "Scholarship",
  education_support: "Scholarship",
  cash_assistance: "Social Protection",
  health: "Health",
  loan: "Loan",
  agriculture: "Agriculture",
  disability: "Disability",
};

const AGENT_STEPS = [
  { title: "profileAgent", detail: "profileAgentDetail" },
  { title: "eligibilityAgent", detail: "eligibilityAgentDetail" },
  { title: "documentsAgent", detail: "documentsAgentDetail" },
  { title: "guidanceAgent", detail: "guidanceAgentDetail" },
] as const;

const CHECKBOX_FIELDS: {
  key: BooleanProfileKey;
  label: TranslationKey;
  description: TranslationKey;
}[] = [
  { key: "isStudent", label: "student", description: "studentDetail" },
  { key: "disability", label: "disability", description: "optionalDetail" },
  { key: "orphan", label: "orphan", description: "optionalDetail" },
  { key: "motherChild", label: "motherChild", description: "householdDetail" },
  { key: "schoolKids", label: "schoolKids", description: "inHousehold" },
  { key: "businessIdea", label: "businessIdea", description: "businessDetail" },
];

function toApiProfile(form: ProfileForm): UserProfile {
  const flags: Record<string, boolean> = {
    ...(form.isStudent ? { is_student: true } : {}),
    ...(form.disability ? { disability: true } : {}),
    ...(form.orphan ? { orphan: true } : {}),
    ...(form.motherChild ? { mother_child: true } : {}),
    ...(form.schoolKids ? { school_kids: true } : {}),
    ...(form.businessIdea ? { business_idea: true } : {}),
  };
  return {
    ...(form.age ? { age: Number(form.age) } : {}),
    ...(form.gender ? { gender: form.gender } : {}),
    ...(form.province ? { province: form.province } : {}),
    ...(form.education_level ? { education_level: form.education_level } : {}),
    ...(form.monthly_income_pkr
      ? { monthly_income_pkr: Number(form.monthly_income_pkr) }
      : {}),
    ...(form.marks_pct ? { marks_pct: Number(form.marks_pct) } : {}),
    ...(form.occupation.trim() ? { occupation: form.occupation.trim() } : {}),
    flags,
  };
}

function profileFieldsFromForm(form: ProfileForm) {
  return {
    age: form.age ? Number(form.age) : null,
    gender: form.gender || null,
    province: form.province || null,
    education_level: form.education_level || null,
    monthly_income_pkr: form.monthly_income_pkr
      ? Number(form.monthly_income_pkr)
      : null,
    marks_pct: form.marks_pct ? Number(form.marks_pct) : null,
    occupation: form.occupation.trim() || null,
    flags: {
      is_student: form.isStudent,
      disability: form.disability,
      orphan: form.orphan,
      mother_child: form.motherChild,
      school_kids: form.schoolKids,
      business_idea: form.businessIdea,
    },
  };
}

function profileFormFromRow(row: UserProfileRow): ProfileForm {
  return {
    age: row.age === null ? "" : String(row.age),
    gender: row.gender ?? "",
    province: row.province ?? "",
    education_level: row.education_level ?? "",
    monthly_income_pkr:
      row.monthly_income_pkr === null ? "" : String(row.monthly_income_pkr),
    marks_pct: row.marks_pct === null ? "" : String(row.marks_pct),
    occupation: row.occupation ?? "",
    isStudent: Boolean(row.flags?.is_student),
    disability: Boolean(row.flags?.disability),
    orphan: Boolean(row.flags?.orphan),
    motherChild: Boolean(row.flags?.mother_child),
    schoolKids: Boolean(row.flags?.school_kids),
    businessIdea: Boolean(row.flags?.business_idea),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isScheme(value: unknown): value is Scheme {
  if (!isRecord(value)) return false;
  const nullableNumbers = [
    value.min_age,
    value.max_age,
    value.max_income_pkr,
    value.min_marks_pct,
  ];
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.category === "string" &&
    typeof value.province === "string" &&
    isStringArray(value.education_levels) &&
    typeof value.gender === "string" &&
    isStringArray(value.required_flags) &&
    isStringArray(value.documents) &&
    typeof value.description_en === "string" &&
    typeof value.description_urdu === "string" &&
    typeof value.official_url === "string" &&
    typeof value.deadline_status === "string" &&
    nullableNumbers.every(
      (number) => number === null || typeof number === "number",
    )
  );
}

function schemeMatchFromSavedRow(row: SavedSchemeRow): SchemeMatch | null {
  if (!isRecord(row.match_snapshot)) return null;
  const snapshot = row.match_snapshot;
  const scheme = snapshot.scheme;
  if (
    !isScheme(scheme) ||
    !isStringArray(snapshot.passed_criteria) ||
    !isStringArray(snapshot.failed_criteria)
  ) {
    return null;
  }

  if (
    !Number.isInteger(row.match_score) ||
    row.match_score < 0 ||
    row.match_score > 100
  ) {
    return null;
  }

  return {
    scheme,
    score: row.match_score,
    passed_criteria: snapshot.passed_criteria,
    failed_criteria: snapshot.failed_criteria,
  };
}

function categoryFor(category: string): string {
  return CATEGORY_LABELS[category.toLowerCase()] ?? "Scholarship";
}

const CATEGORY_TRANSLATION_KEYS: Record<string, TranslationKey> = {
  All: "all",
  Scholarship: "scholarship",
  "Social Protection": "socialProtection",
  Health: "health",
  Loan: "loan",
  Agriculture: "agriculture",
  Disability: "disabilityCategory",
  Saved: "saved",
};

function translatedCategory(category: string, language: PreferredLanguage): string {
  const label = CATEGORY_TRANSLATION_KEYS[category]
    ? category
    : categoryFor(category);
  return translate(language, CATEGORY_TRANSLATION_KEYS[label] ?? "scholarship");
}

function renderChatContent(content: string) {
  return content.split(/(\*\*[^*\n]+?\*\*)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong className="font-semibold text-[#07301d]" key={index}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part.replace(/\*\*/g, "");
  });
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error(
      `${url} returned HTTP ${response.status} instead of JSON. Check the deployed API route.`,
    );
  }
  const result = await response.json();
  if (!response.ok) {
    const detail =
      typeof result.detail === "string" ? result.detail : "Please try again in a moment.";
    throw new Error(detail);
  }
  return result as T;
}

function LeafMark({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 40 40"
    >
      <path
        d="M31.8 7.8C20.3 7.4 11.6 10.1 8 17.4c-2.8 5.7.5 11.8 6.3 12.2 7.9.5 13.8-7.9 17.5-21.8Z"
        fill="currentColor"
      />
      <path d="M8.8 32.2c4.2-7.2 9.2-11.9 16.4-16.5" stroke="white" strokeWidth="2" />
    </svg>
  );
}

function CheckIcon({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 20 20">
      <path d="m4 10.5 4 4 8-9" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
    </svg>
  );
}

function MicrophoneIcon({ active = false }: { active?: boolean }) {
  return (
    <svg aria-hidden="true" className="size-5" fill="none" viewBox="0 0 24 24">
      <rect
        height="12"
        rx="6"
        stroke="currentColor"
        strokeWidth="1.8"
        width="8"
        x="8"
        y="3"
      />
      <path
        d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-4 0h8"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.8"
      />
      {active ? <circle cx="18.5" cy="5.5" fill="currentColor" r="2.5" /> : null}
    </svg>
  );
}

function FormField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-semibold text-[#214331]">{label}</span>
      {children}
    </label>
  );
}

function Home() {
  const [profile, setProfile] = useState<ProfileForm>(EMPTY_PROFILE);
  const [quickMessage, setQuickMessage] = useState("");
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [selectedCategory, setSelectedCategory] =
    useState<SchemeFilter>("All");
  const [checkedDocuments, setCheckedDocuments] = useState<Record<string, boolean>>({});
  const [savedMatches, setSavedMatches] = useState<Record<string, SchemeMatch>>({});
  const [savingSchemeIds, setSavingSchemeIds] = useState<Record<string, boolean>>({});
  const [savingDocumentNames, setSavingDocumentNames] = useState<Record<string, boolean>>({});
  const [accountDataLoading, setAccountDataLoading] = useState(Boolean(supabase));
  const [accountPersistenceError, setAccountPersistenceError] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [pipelineStep, setPipelineStep] = useState(-1);
  const [pipelineComplete, setPipelineComplete] = useState(false);
  const [pipelineErrorStep, setPipelineErrorStep] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState("");
  const [chatError, setChatError] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [preferredLanguage, setPreferredLanguage] =
    useState<PreferredLanguage>("en");
  const [languageLoaded, setLanguageLoaded] = useState(false);
  const [languageNotice, setLanguageNotice] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const languageWasChanged = useRef(false);
  const preferredLanguageRef = useRef<PreferredLanguage>("en");
  const currentUserId = useRef<string | null>(null);
  const loadedAccountId = useRef<string | null>(null);
  const speechRecognition = useRef<SpeechRecognizer | null>(null);

  const userId = user?.id;
  currentUserId.current = userId ?? null;
  const t = (
    key: TranslationKey,
    variables?: Record<string, string | number>,
  ) => translate(preferredLanguage, key, variables);
  const pageDirection = preferredLanguage === "ur" ? "rtl" : "ltr";
  const pageLanguage =
    preferredLanguage === "ur"
      ? "ur"
      : preferredLanguage === "roman_urdu"
        ? "ur-Latn"
        : "en";

  useEffect(
    () => () => {
      const recognition = speechRecognition.current;
      speechRecognition.current = null;
      if (recognition) {
        recognition.onend = null;
        recognition.onerror = null;
        recognition.abort();
      }
    },
    [],
  );

  useEffect(() => {
    try {
      const savedLanguage = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (isPreferredLanguage(savedLanguage)) {
        preferredLanguageRef.current = savedLanguage;
        setPreferredLanguage(savedLanguage);
      }
    } catch {
      setLanguageNotice(
        translate(preferredLanguageRef.current, "languageLoadFailed"),
      );
    } finally {
      setLanguageLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!supabase) return;

    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setUser(session?.user ?? null);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setLanguageNotice(
          translate(preferredLanguageRef.current, "authStatusFailed", {
            error: error.message,
          }),
        );
      }
      setUser(data.session?.user ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client || !languageLoaded) return;
    let active = true;
    if (!userId) {
      setAccountDataLoading(false);
      if (loadedAccountId.current) {
        setIsAdmin(false);
        setProfile(EMPTY_PROFILE);
        setAnalysis(null);
        setChatMessages([]);
        setSavedMatches({});
        setCheckedDocuments({});
        setSelectedCategory("All");
        setSavingSchemeIds({});
        setSavingDocumentNames({});
        loadedAccountId.current = null;
      }
      return () => {
        active = false;
      };
    }

    if (loadedAccountId.current !== userId) {
      setIsAdmin(false);
      setProfile(EMPTY_PROFILE);
      setAnalysis(null);
      setChatMessages([]);
      setSavedMatches({});
      setCheckedDocuments({});
      setSelectedCategory("All");
      setSavingSchemeIds({});
      setSavingDocumentNames({});
      loadedAccountId.current = userId;
    }
    setAccountDataLoading(true);
    setAccountPersistenceError("");
    void (async () => {
      const [profileResult, savedResult, checklistResult] = await Promise.all([
        client
          .from("user_profiles")
          .select(
            "age, gender, province, education_level, monthly_income_pkr, marks_pct, occupation, flags, preferred_language, is_admin",
          )
          .eq("user_id", userId)
          .maybeSingle(),
        client
          .from("saved_schemes")
          .select("scheme_id, match_score, match_snapshot")
          .eq("user_id", userId),
        client
          .from("user_checklists")
          .select("document_name, is_checked")
          .eq("user_id", userId),
      ]);
      if (!active) return;

      const errors: string[] = [];
      if (profileResult.error) {
        setIsAdmin(false);
        errors.push(`Could not load your saved profile: ${profileResult.error.message}`);
      } else {
        const row = profileResult.data as UserProfileRow | null;
        setIsAdmin(row?.is_admin === true);
        setProfile(row ? profileFormFromRow(row) : EMPTY_PROFILE);
        if (row && !languageWasChanged.current && isPreferredLanguage(row.preferred_language)) {
          preferredLanguageRef.current = row.preferred_language;
          setPreferredLanguage(row.preferred_language);
          try {
            window.localStorage.setItem(LANGUAGE_STORAGE_KEY, row.preferred_language);
          } catch {
            setLanguageNotice(
              translate(
                preferredLanguageRef.current,
                "accountLanguageLoadFailed",
              ),
            );
          }
        }

        if (
          !row ||
          languageWasChanged.current ||
          !isPreferredLanguage(row.preferred_language)
        ) {
          const { error } = await client.from("user_profiles").upsert(
            {
              user_id: userId,
              preferred_language: preferredLanguageRef.current,
            },
            { onConflict: "user_id" },
          );
          if (error) errors.push(`Language sync failed: ${error.message}`);
        }
      }

      if (!active) return;
      if (savedResult.error) {
        errors.push(`Could not load saved schemes: ${savedResult.error.message}`);
      } else {
        const records: Record<string, SchemeMatch> = {};
        for (const row of (savedResult.data ?? []) as SavedSchemeRow[]) {
          const match = schemeMatchFromSavedRow(row);
          if (match) {
            records[row.scheme_id] = match;
          } else {
            errors.push(`Saved scheme "${row.scheme_id}" has invalid saved details.`);
          }
        }
        setSavedMatches(records);
      }

      if (checklistResult.error) {
        errors.push(`Could not load your document checklist: ${checklistResult.error.message}`);
      } else {
        const checked: Record<string, boolean> = {};
        for (const row of checklistResult.data ?? []) {
          if (typeof row.document_name === "string") {
            checked[row.document_name] = Boolean(row.is_checked);
          }
        }
        setCheckedDocuments(checked);
      }

      if (!active) return;
      setAccountPersistenceError(errors.join(" "));
      setAccountDataLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [userId, languageLoaded]);

  useEffect(() => {
    if (!isAnalyzing) return;
    const timer = window.setInterval(() => {
      setPipelineStep((current) => (current < 2 ? current + 1 : current));
    }, 850);
    return () => window.clearInterval(timer);
  }, [isAnalyzing]);

  const visibleMatches =
    selectedCategory === "Saved"
      ? Object.values(savedMatches)
      : analysis?.matches.filter(
          (match) =>
            selectedCategory === "All" ||
            categoryFor(match.scheme.category) === selectedCategory,
        ) ?? [];

  async function selectPreferredLanguage(language: PreferredLanguage) {
    setPreferredLanguage(language);
    preferredLanguageRef.current = language;
    setLanguageNotice("");
    languageWasChanged.current = true;
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      setLanguageNotice(translate(language, "languageSaveFailed"));
    }

    if (!user || !supabase) {
      setLanguageNotice(translate(language, "languageLocalSaved"));
      return;
    }
    const { error } = await supabase.from("user_profiles").upsert(
      {
        user_id: user.id,
        preferred_language: language,
      },
      { onConflict: "user_id" },
    );
    if (error) {
      setLanguageNotice(
        translate(language, "languageSyncFailed", { error: error.message }),
      );
      return;
    }
    setLanguageNotice(translate(language, "languageSaved"));
  }

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) {
      setLanguageNotice(t("signOutFailed", { error: error.message }));
      return;
    }
    languageWasChanged.current = false;
    setLanguageNotice(t("signedOut"));
  }

  async function runAnalysis(form: ProfileForm, message: string) {
    setErrorMessage("");
    setAccountPersistenceError("");
    setChatError("");
    setAnalysis(null);
    setChatMessages([]);
    setPipelineStep(0);
    setPipelineComplete(false);
    setPipelineErrorStep(null);
    setIsAnalyzing(true);

    const apiProfile = toApiProfile(form);
    try {
      if (user && supabase) {
        const { error } = await supabase.from("user_profiles").upsert(
          {
            user_id: user.id,
            ...profileFieldsFromForm(form),
            preferred_language: preferredLanguageRef.current,
          },
          { onConflict: "user_id" },
        );
        if (error) {
          throw new Error(`Your profile could not be saved: ${error.message}`);
        }
      }

      const result = await postJson<AnalyzeResponse>("/api/analyze", {
        profile: apiProfile,
        preferred_language: preferredLanguage,
        ...(message.trim() ? { message: message.trim() } : {}),
      });
      setAnalysis(result);
      setSelectedCategory("All");
      setPipelineStep(3);

      try {
        const guidance = await postJson<ChatResponse>("/api/chat", {
          message: "Mere liye sab se munasib schemes aur aglay steps summarize karein.",
          profile: apiProfile,
          matched_schemes: result.matches,
          preferred_language: preferredLanguage,
        });
        setChatMessages([{ role: "assistant", content: guidance.reply }]);
        setPipelineComplete(true);
      } catch (error) {
        setPipelineErrorStep(3);
        setErrorMessage(
          `Your matches are ready, but guidance could not load: ${
            error instanceof Error ? error.message : "Please try again."
          }`,
        );
      }
    } catch (error) {
      setPipelineErrorStep(pipelineStep < 0 ? 0 : pipelineStep);
      setErrorMessage(
        error instanceof Error ? error.message : "We could not analyze your profile.",
      );
    } finally {
      setIsAnalyzing(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runAnalysis(profile, quickMessage);
  }

  function fillDemoProfile() {
    setProfile(DEMO_PROFILE);
    setQuickMessage(DEMO_MESSAGE);
    void runAnalysis(DEMO_PROFILE, DEMO_MESSAGE);
  }

  async function sendChatMessage(message: string) {
    const trimmed = message.trim();
    if (!trimmed || !analysis || isChatLoading) return;

    const conversationHistory = chatMessages.slice(-8).map(({ role, content }) => ({
      role,
      content: content.slice(-1000),
    }));
    setChatMessages((current) => [...current, { role: "user", content: trimmed }]);
    setChatDraft("");
    setChatError("");
    setIsChatLoading(true);
    try {
      const response = await postJson<ChatResponse>("/api/chat", {
        message: trimmed,
        profile: analysis.profile,
        matched_schemes: analysis.matches,
        conversation_history: conversationHistory,
        preferred_language: preferredLanguage,
      });
      setChatMessages((current) => [
        ...current,
        { role: "assistant", content: response.reply },
      ]);
    } catch (error) {
      setChatError(
        error instanceof Error ? error.message : t("chatSendFailed"),
      );
    } finally {
      setIsChatLoading(false);
    }
  }

  function startVoiceInput() {
    if (isListening) {
      speechRecognition.current?.stop();
      return;
    }
    if (!window.isSecureContext) {
      setChatError(t("voiceSecureContextRequired"));
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setChatError(t("unsupportedVoice"));
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = preferredLanguage === "en" ? "en-US" : "ur-PK";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript;
      if (transcript) {
        setChatDraft((current) => `${current}${current ? " " : ""}${transcript}`);
      }
    };
    recognition.onerror = (event) => {
      const errorKey: TranslationKey =
        event.error === "not-allowed" || event.error === "service-not-allowed"
          ? "voicePermissionDenied"
          : event.error === "audio-capture"
            ? "voiceMicUnavailable"
            : event.error === "no-speech"
              ? "voiceNoSpeech"
              : event.error === "network"
                ? "voiceNetworkError"
                : event.error === "language-not-supported"
                  ? "voiceLanguageUnsupported"
                  : "voiceStartFailed";
      if (event.error !== "aborted") setChatError(t(errorKey));
      setIsListening(false);
      speechRecognition.current = null;
    };
    recognition.onend = () => {
      setIsListening(false);
      speechRecognition.current = null;
    };
    setChatError("");
    speechRecognition.current = recognition;
    try {
      recognition.start();
      setIsListening(true);
    } catch {
      speechRecognition.current = null;
      setIsListening(false);
      setChatError(t("voiceStartFailed"));
    }
  }

  async function toggleSavedScheme(match: SchemeMatch) {
    if (!user || !supabase) {
      setIsAuthModalOpen(true);
      return;
    }
    const schemeId = match.scheme.id;
    if (savingSchemeIds[schemeId]) return;

    const wasSaved = Boolean(savedMatches[schemeId]);
    const previousMatch = savedMatches[schemeId];
    setSavingSchemeIds((current) => ({ ...current, [schemeId]: true }));
    setAccountPersistenceError("");
    setSavedMatches((current) => {
      const next = { ...current };
      if (wasSaved) delete next[schemeId];
      else next[schemeId] = match;
      return next;
    });

    const result = wasSaved
      ? await supabase
          .from("saved_schemes")
          .delete()
          .eq("user_id", user.id)
          .eq("scheme_id", schemeId)
      : await supabase.from("saved_schemes").upsert(
          {
            user_id: user.id,
            scheme_id: schemeId,
            match_score: match.score,
            match_snapshot: match,
          },
          { onConflict: "user_id,scheme_id" },
        );
    if (currentUserId.current !== user.id) return;
    setSavingSchemeIds((current) => {
      const next = { ...current };
      delete next[schemeId];
      return next;
    });
    if (result.error) {
      setSavedMatches((current) => {
        const next = { ...current };
        if (previousMatch) next[schemeId] = previousMatch;
        else delete next[schemeId];
        return next;
      });
      setAccountPersistenceError(
        `Could not ${wasSaved ? "remove" : "save"} this scheme: ${result.error.message}`,
      );
    }
  }

  async function toggleDocument(document: string) {
    if (savingDocumentNames[document]) return;
    const wasChecked = Boolean(checkedDocuments[document]);
    const isChecked = !wasChecked;
    setCheckedDocuments((current) => ({ ...current, [document]: isChecked }));
    if (!user || !supabase) return;

    setSavingDocumentNames((current) => ({ ...current, [document]: true }));
    setAccountPersistenceError("");
    const { error } = await supabase.from("user_checklists").upsert(
      {
        user_id: user.id,
        document_name: document,
        is_checked: isChecked,
      },
      { onConflict: "user_id,document_name" },
    );
    if (currentUserId.current !== user.id) return;
    setSavingDocumentNames((current) => {
      const next = { ...current };
      delete next[document];
      return next;
    });
    if (error) {
      setCheckedDocuments((current) => ({ ...current, [document]: wasChecked }));
      setAccountPersistenceError(`Could not save this checklist change: ${error.message}`);
    }
  }

  function downloadChecklist() {
    if (!analysis) return;
    const contents = [
      "HaqSathi AI — Document checklist",
      "",
      ...analysis.documents.map(
        (item) =>
          `${checkedDocuments[item.document] ? "[x]" : "[ ]"} ${item.document}\n    ${item.tip_roman_urdu}`,
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([contents], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "haqsathi-document-checklist.txt";
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 1000);
  }

  return (
    <main
      className="min-h-screen bg-[#f4f8f5] text-[#173525]"
      dir={pageDirection}
      lang={pageLanguage}
    >
      <header className="relative overflow-hidden bg-[#07301d] text-white">
        <div aria-hidden="true" className="hero-orb hero-orb-one" />
        <div aria-hidden="true" className="hero-orb hero-orb-two" />
        <div className="relative mx-auto max-w-7xl px-5 pb-12 pt-6 sm:px-8 lg:px-10">
          <nav className="flex items-center justify-between gap-4">
            <a className="flex items-center gap-3" href="/" aria-label="HaqSathi AI home">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-white/10 text-[#f2b705]">
                <LeafMark className="size-8" />
              </span>
              <span>
                <span className="block text-lg font-bold tracking-tight">HaqSathi AI</span>
                <span className="block text-xs text-white/65">{t("appTagline")}</span>
              </span>
            </a>
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm text-white/80 sm:flex">
                <span className="size-2 rounded-full bg-[#f2b705]" />
                {t("languages")}
              </div>
              {user ? (
                <div className="flex items-center gap-2">
                  {isAdmin ? (
                    <a
                      className="rounded-lg px-2 py-1 text-sm font-semibold text-[#f2d36e] transition hover:bg-white/10"
                      href="/admin"
                    >
                      {t("admin")}
                    </a>
                  ) : null}
                  <span className="hidden max-w-36 truncate text-xs text-white/75 sm:inline">
                    {user.email}
                  </span>
                  <button
                    className="min-h-10 rounded-xl border border-white/25 px-3 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
                    onClick={() => void signOut()}
                    type="button"
                  >
                    {t("signOut")}
                  </button>
                </div>
              ) : (
                <button
                  className="min-h-10 rounded-xl border border-white/25 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/10"
                  onClick={() => setIsAuthModalOpen(true)}
                  type="button"
                >
                  {t("signIn")}
                </button>
              )}
            </div>
          </nav>

          <div className="mt-14 grid items-end gap-8 md:grid-cols-[1fr_auto]">
            <div className="max-w-3xl">
              <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#f2d36e]">
                {t("heroEyebrow")}
              </p>
              <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
                <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
                  {t("heroTitle")}
                </h1>
                <span className="pb-1 text-3xl font-semibold text-[#f2b705]" dir="rtl" lang="ur">
                  حق ساتھی
                </span>
              </div>
              <p className="mt-5 max-w-2xl text-base leading-7 text-white/75 sm:text-lg">
                {t("heroSubtitle")}
              </p>
            </div>
            <button
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#f2b705] px-5 py-3 text-sm font-bold text-[#173525] shadow-lg shadow-black/10 transition hover:bg-[#ffca22] disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isAnalyzing || accountDataLoading}
              onClick={fillDemoProfile}
              type="button"
            >
              <span aria-hidden="true">✦</span>
              {t("demoFill")}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 pb-12 sm:px-8 lg:px-10">
        <section
          aria-label={t("pipeline")}
          className="relative z-10 -mt-5 rounded-2xl border border-[#e1ebe4] bg-white p-4 shadow-[0_12px_35px_-24px_rgba(7,48,29,0.3)] sm:p-5"
        >
          <div className="relative grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-0">
            {AGENT_STEPS.map((step, index) => {
              const isDone = pipelineComplete || index < pipelineStep;
              const isActive = isAnalyzing && index === pipelineStep;
              const isError = pipelineErrorStep === index;
              return (
                <div className="relative z-10 flex flex-col items-center gap-2 px-2 py-2 text-center" key={step.title}>
                  <span
                    className={`flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                      isError
                        ? "bg-red-50 text-red-600"
                        : isDone
                          ? "bg-[#0b6e3f] text-white"
                          : isActive
                            ? "bg-[#eaf5ee] text-[#0b6e3f] ring-2 ring-[#0b6e3f]/20"
                            : "bg-[#f1f5f2] text-[#8a9b8f]"
                    }`}
                  >
                    {isDone ? <CheckIcon className="size-5" /> : index + 1}
                  </span>
                  <span className="min-h-9">
                    <span className={`block text-sm font-bold ${isActive ? "text-[#0b6e3f]" : "text-[#254532]"}`}>
                      {t(step.title)} {t("agentSuffix")}
                    </span>
                    <span className="mt-0.5 block text-xs text-[#7b8d81]">
                      {isError
                        ? t("needsRetry")
                        : isActive
                          ? t("working")
                          : t(step.detail)}
                    </span>
                  </span>
                </div>
              );
            })}
            <span
              aria-hidden="true"
              className="absolute left-[12.5%] right-[12.5%] top-7 hidden h-[1.5px] bg-[#e1ebe4] md:block"
            >
              <span
                className="block h-full bg-[#0b6e3f] transition-[width] duration-500"
                style={{
                  width: pipelineComplete
                    ? "100%"
                    : `${(Math.min(Math.max(pipelineStep, 0), AGENT_STEPS.length - 1) / (AGENT_STEPS.length - 1)) * 100}%`,
                }}
              />
            </span>
          </div>
        </section>

        <section
          aria-label={t("preferredLanguage")}
          className="mt-5 flex flex-col gap-3 rounded-2xl border border-[#e1ebe4] bg-white px-4 py-4 shadow-[0_12px_35px_-28px_rgba(7,48,29,0.25)] sm:flex-row sm:items-center sm:justify-between sm:px-5"
        >
          <h2 className="text-sm font-bold text-[#214331]">{t("preferredLanguage")}</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("chooseResponseLanguage")}>
            {LANGUAGE_OPTIONS.map((option) => (
              <button
                aria-pressed={preferredLanguage === option.value}
                className={`min-h-10 rounded-full border px-4 py-2 text-sm font-semibold transition ${
                  preferredLanguage === option.value
                    ? "border-[#0b6e3f] bg-[#0b6e3f] text-white"
                    : "border-[#dce8df] bg-white text-[#526c5b] hover:border-[#93b9a0]"
                }`}
                dir={option.value === "ur" ? "rtl" : undefined}
                key={option.value}
                onClick={() => void selectPreferredLanguage(option.value)}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
        </section>
        <div aria-live="polite" className="min-h-8 pt-2">
          {languageNotice ? (
            <p className="text-xs text-[#637b69] sm:text-right" role="status">
              {languageNotice}
            </p>
          ) : (
            <p className="text-xs text-[#7b8d81] sm:text-right">
              {t("languageDescription")}
            </p>
          )}
        </div>

        {errorMessage ? (
          <div
            className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
            role="alert"
          >
            {errorMessage}
          </div>
        ) : null}

        <div className="mt-7 grid items-start gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,0.8fr)]">
          <div className="min-w-0 space-y-6">
            <form
              className="rounded-3xl border border-[#e1ebe4] bg-white p-5 shadow-[0_12px_38px_-30px_rgba(7,48,29,0.35)] sm:p-7"
              onSubmit={handleFormSubmit}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.15em] text-[#0b6e3f]">
                    {t("yourProfile")}
                  </p>
                  <h2 className="mt-1 text-xl font-bold tracking-tight text-[#173525]">
                    {t("profileTitle")}
                  </h2>
                  <p className="mt-1 text-sm text-[#738579]">
                    {t("profilePrivacy")}
                  </p>
                </div>
                <span className="rounded-full bg-[#f1f7f3] px-3 py-1.5 text-xs font-semibold text-[#42634e]">
                  {t("takesMinute")}
                </span>
              </div>

              <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField label={t("age")}>
                  <input
                    className="form-input"
                    max="120"
                    min="0"
                    onChange={(event) => setProfile({ ...profile, age: event.target.value })}
                    placeholder={t("ageExample")}
                    type="number"
                    value={profile.age}
                  />
                </FormField>
                <FormField label={t("gender")}>
                  <select
                    className="form-input"
                    onChange={(event) => setProfile({ ...profile, gender: event.target.value })}
                    value={profile.gender}
                  >
                    <option value="">{t("selectOptional")}</option>
                    <option value="female">{t("female")}</option>
                    <option value="male">{t("male")}</option>
                    <option value="other">{t("selfDescribe")}</option>
                  </select>
                </FormField>
                <FormField label={t("province")}>
                  <select
                    className="form-input"
                    onChange={(event) => setProfile({ ...profile, province: event.target.value })}
                    value={profile.province}
                  >
                    <option value="">{t("selectProvince")}</option>
                    <option>Punjab</option>
                    <option>Sindh</option>
                    <option>Khyber Pakhtunkhwa</option>
                    <option>Balochistan</option>
                    <option>Islamabad</option>
                    <option>Gilgit-Baltistan</option>
                    <option>Azad Jammu and Kashmir</option>
                  </select>
                </FormField>
                <FormField label={t("education")}>
                  <select
                    className="form-input"
                    onChange={(event) =>
                      setProfile({ ...profile, education_level: event.target.value })
                    }
                    value={profile.education_level}
                  >
                    <option value="">{t("selectEducation")}</option>
                    <option value="matric">{t("matric")}</option>
                    <option value="intermediate">{t("intermediate")}</option>
                    <option value="undergraduate">{t("undergraduate")}</option>
                    <option value="graduate">{t("graduate")}</option>
                  </select>
                </FormField>
                <FormField label={t("monthlyIncome")}>
                  <input
                    className="form-input"
                    min="0"
                    onChange={(event) =>
                      setProfile({ ...profile, monthly_income_pkr: event.target.value })
                    }
                    placeholder={t("incomeExample")}
                    type="number"
                    value={profile.monthly_income_pkr}
                  />
                </FormField>
                <FormField label={t("marks")}>
                  <div className="relative">
                    <input
                      className="form-input pr-10"
                      max="100"
                      min="0"
                      onChange={(event) =>
                        setProfile({ ...profile, marks_pct: event.target.value })
                      }
                      placeholder={t("marksExample")}
                      type="number"
                      value={profile.marks_pct}
                    />
                    <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-[#7b8d81]">
                      %
                    </span>
                  </div>
                </FormField>
                <div className="sm:col-span-2 lg:col-span-3">
                  <FormField label={t("occupation")}>
                    <input
                      className="form-input"
                      onChange={(event) =>
                        setProfile({ ...profile, occupation: event.target.value })
                      }
                      placeholder={t("occupationExample")}
                      type="text"
                      value={profile.occupation}
                    />
                  </FormField>
                </div>
              </div>

              <fieldset className="mt-6">
                <legend className="text-sm font-bold text-[#214331]">
                  {t("extraDetails")}
                </legend>
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {CHECKBOX_FIELDS.map((field) => (
                    <label
                      className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e7eee9] p-3 transition hover:border-[#9ac5a9] hover:bg-[#f8fbf9]"
                      key={field.key}
                    >
                      <input
                        checked={profile[field.key]}
                        className="mt-0.5 size-4 accent-[#0b6e3f]"
                        onChange={(event) =>
                          setProfile({
                            ...profile,
                            [field.key]: event.target.checked,
                          })
                        }
                        type="checkbox"
                      />
                      <span>
                        <span className="block text-sm font-semibold text-[#294a35]">
                          {t(field.label)}
                        </span>
                        <span className="mt-0.5 block text-xs text-[#849389]">
                          {t(field.description)}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="mt-6 rounded-2xl bg-[#f6faf7] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-sm font-bold text-[#214331]" htmlFor="quick-message">
                    {t("quickExplain")}
                  </label>
                  <span className="hidden rounded-full border border-[#dce9df] px-2.5 py-1 text-[11px] font-medium text-[#71867a] sm:inline-flex">
                    {t("quickLanguages")}
                  </span>
                </div>
                <textarea
                  className="form-input mt-3 min-h-24 resize-y"
                  id="quick-message"
                  maxLength={5000}
                  onChange={(event) => setQuickMessage(event.target.value)}
                  dir="auto"
                  placeholder={t("quickPlaceholder")}
                  value={quickMessage}
                />
              </div>

              <div className="mt-5 flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
                <p className="text-xs leading-5 text-[#849389]">
                  {t("profileUse")}
                </p>
                <button
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#0b6e3f] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#085a33] disabled:cursor-wait disabled:opacity-65"
                  disabled={isAnalyzing || accountDataLoading}
                  type="submit"
                >
                  {isAnalyzing ? (
                    <>
                      <span className="size-4 animate-spin rounded-full border-2 border-white/35 border-t-white" />
                      {t("checkingMatches")}
                    </>
                  ) : (
                    <>
                      {t("findMatches")}
                      <span aria-hidden="true">→</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            <section aria-labelledby="matches-heading" className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.15em] text-[#0b6e3f]">
                    {t("explained")}
                  </p>
                  <h2 className="mt-1 text-2xl font-bold tracking-tight" id="matches-heading">
                    {t("opportunityMatches")}
                  </h2>
                </div>
                {analysis ? (
                  <span className="rounded-full border border-[#dce9df] bg-white px-3 py-1.5 text-xs font-medium text-[#607568]">
                    {t("schemesChecked", {
                      count: analysis.matches.length,
                      source: analysis.data_source === "csv" ? t("demoData") : t("liveData"),
                    })}
                  </span>
                ) : null}
              </div>
              {analysis && !user ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e7eee9] bg-white px-4 py-3">
                  <p className="text-sm text-[#738579]">
                    {t("signInProgress")}
                  </p>
                  <button
                    className="text-sm font-bold text-[#0b6e3f] underline-offset-2 hover:underline"
                    onClick={() => setIsAuthModalOpen(true)}
                    type="button"
                  >
                    {t("signIn")}
                  </button>
                </div>
              ) : null}
              {accountPersistenceError ? (
                <p
                  className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950"
                  role="alert"
                >
                  {accountPersistenceError}
                </p>
              ) : null}

              <div aria-label={t("filterSchemes")} className="flex gap-2 overflow-x-auto pb-1">
                {[...CATEGORY_FILTERS, "Saved" as const].map((category) => (
                  <button
                    aria-pressed={selectedCategory === category}
                    className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition ${
                      selectedCategory === category
                        ? "border-[#0b6e3f] bg-[#0b6e3f] text-white"
                        : "border-[#dce8df] bg-white text-[#526c5b] hover:border-[#93b9a0]"
                    }`}
                    key={category}
                    onClick={() => setSelectedCategory(category)}
                    type="button"
                  >
                    {translatedCategory(category, preferredLanguage)}
                  </button>
                ))}
              </div>

              {!analysis && selectedCategory !== "Saved" ? (
                <div className="rounded-3xl border border-dashed border-[#ccddd1] bg-white/70 px-6 py-10 text-center">
                  <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#eaf4ed] text-2xl text-[#0b6e3f]">
                    ✦
                  </span>
                  <h3 className="mt-4 font-bold text-[#294a35]">{t("matchesWillAppear")}</h3>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#788a7e]">
                    {t("matchesExplanation")}
                  </p>
                </div>
              ) : visibleMatches.length ? (
                <div className="space-y-4">
                  {visibleMatches.map((match) => (
                    <article
                      className="rounded-3xl border border-[#e1ebe4] bg-white p-5 shadow-[0_12px_38px_-32px_rgba(7,48,29,0.4)] sm:p-6"
                      key={match.scheme.id}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-[#edf6ef] px-3 py-1 text-xs font-bold text-[#0b6e3f]">
                              {translatedCategory(match.scheme.category, preferredLanguage)}
                            </span>
                            <span className="text-xs text-[#829187]">
                              {match.scheme.province === "all" ? t("pakistanWide") : match.scheme.province}
                            </span>
                          </div>
                          <h3 className="mt-3 text-lg font-bold text-[#173525]">
                            {match.scheme.name}
                          </h3>
                          <p className="mt-1 text-sm leading-6 text-[#627568]">
                            {preferredLanguage === "ur" && match.scheme.description_urdu
                              ? match.scheme.description_urdu
                              : match.scheme.description_en}
                          </p>
                          {preferredLanguage !== "ur" && match.scheme.description_urdu ? (
                            <p
                              className="mt-2 text-sm leading-7 text-[#627568]"
                              dir="rtl"
                              lang="ur"
                            >
                              {match.scheme.description_urdu}
                            </p>
                          ) : null}
                        </div>
                        <div className="w-full rounded-2xl bg-[#f5f9f6] p-3 sm:w-32 sm:shrink-0">
                          <div className="flex items-baseline justify-between sm:block">
                            <span className="text-2xl font-extrabold tracking-tight text-[#0b6e3f]">
                              {match.score}%
                            </span>
                            <span className="text-xs font-medium text-[#788a7e] sm:ml-1">
                              {t("match")}
                            </span>
                          </div>
                          <div
                            aria-label={t("percentMatch", { score: match.score })}
                            className="mt-2 h-2 overflow-hidden rounded-full bg-[#dfeae2]"
                            role="img"
                          >
                            <span
                              className="block h-full rounded-full bg-[#0b6e3f] transition-[width]"
                              style={{ width: `${match.score}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="mt-5 grid gap-4 border-t border-[#edf2ee] pt-4 sm:grid-cols-2">
                        <div>
                          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#537360]">
                            {t("matchedCriteria")}
                          </p>
                          {match.passed_criteria.length ? (
                            <ul className="space-y-2">
                              {match.passed_criteria.map((criterion) => (
                                <li className="flex gap-2 text-sm leading-5 text-[#3d684d]" key={criterion}>
                                  <span aria-hidden="true" className="font-bold text-[#0b6e3f]">✔</span>
                                  {criterion}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-sm text-[#849389]">{t("noCriteriaConfirmed")}</p>
                          )}
                        </div>
                        <div>
                          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#8a6743]">
                            {t("stillToCheck")}
                          </p>
                          {match.failed_criteria.length ? (
                            <ul className="space-y-2">
                              {match.failed_criteria.map((criterion) => (
                                <li className="flex gap-2 text-sm leading-5 text-[#756753]" key={criterion}>
                                  <span aria-hidden="true" className="font-bold text-[#b47b22]">✘</span>
                                  {criterion}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-sm text-[#3d684d]">{t("noUnmetCriteria")}</p>
                          )}
                        </div>
                      </div>

                      {match.scheme.documents.length ? (
                        <div className="mt-4">
                          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#71867a]">
                            {t("documentsListed")}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {match.scheme.documents.map((document) => (
                              <span
                                className="rounded-lg border border-[#e2ebe5] bg-[#f8fbf9] px-2.5 py-1.5 text-xs font-medium text-[#536b5b]"
                                key={document}
                              >
                                {document.replaceAll("_", " ")}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#edf2ee] pt-4">
                        <p className="text-xs text-[#7d8c82]">
                          {t("deadline")}: {match.scheme.deadline_status.replaceAll("_", " ")}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            aria-label={`${savedMatches[match.scheme.id] ? t("removeSaved") : t("save")} ${match.scheme.name}`}
                            className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold transition disabled:cursor-wait disabled:opacity-60 ${
                              savedMatches[match.scheme.id]
                                ? "border-[#0b6e3f] bg-[#edf6ef] text-[#0b6e3f]"
                                : "border-[#dce8df] bg-white text-[#526c5b] hover:border-[#93b9a0]"
                            }`}
                            disabled={Boolean(savingSchemeIds[match.scheme.id]) || accountDataLoading}
                            onClick={() => void toggleSavedScheme(match)}
                            type="button"
                          >
                            {savingSchemeIds[match.scheme.id]
                              ? t("saving")
                              : savedMatches[match.scheme.id]
                                ? t("savedRemove")
                                : t("save")}
                          </button>
                          {match.scheme.official_url ? (
                            <a
                              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#0b6e3f] px-4 py-2 text-sm font-bold text-[#0b6e3f] transition hover:bg-[#edf6ef]"
                              href={match.scheme.official_url}
                              rel="noreferrer"
                              target="_blank"
                            >
                              {t("officialPortal")} <span aria-hidden="true">↗</span>
                            </a>
                          ) : (
                            <span className="text-xs text-[#849389]">{t("portalMissing")}</span>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-[#e1ebe4] bg-white px-5 py-8 text-center text-sm text-[#738579]">
                  {selectedCategory === "Saved" ? (
                    user ? (
                      accountDataLoading ? (
                        t("loadingSaved")
                      ) : (
                        t("noSaved")
                      )
                    ) : (
                      <div className="space-y-2">
                        <p>{t("signInSaved")}</p>
                        <button
                          className="font-bold text-[#0b6e3f] underline-offset-2 hover:underline"
                          onClick={() => setIsAuthModalOpen(true)}
                          type="button"
                        >
                          {t("signIn")}
                        </button>
                      </div>
                    )
                  ) : (
                    t("noMatches")
                  )}
                </div>
              )}
            </section>

            {analysis ? (
              <section
                aria-labelledby="documents-heading"
                className="rounded-3xl border border-[#e1ebe4] bg-white p-5 shadow-[0_12px_38px_-30px_rgba(7,48,29,0.35)] sm:p-7"
                id="document-checklist"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.15em] text-[#0b6e3f]">
                      {t("checklist")}
                    </p>
                    <h2 className="mt-1 text-xl font-bold tracking-tight" id="documents-heading">
                      {t("documentsToPrepare")}
                    </h2>
                    <p className="mt-1 text-sm text-[#788a7e]">
                      {t("checklistDescription")}
                    </p>
                  </div>
                  <div className="no-print flex flex-wrap gap-2">
                    <button
                      className="rounded-xl border border-[#dce8df] px-3 py-2 text-xs font-bold text-[#42634e] transition hover:bg-[#f5f9f6] sm:text-sm"
                      onClick={() => window.print()}
                      type="button"
                    >
                      {t("printPdf")}
                    </button>
                    <button
                      className="rounded-xl bg-[#0b6e3f] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#085a33] sm:text-sm"
                      onClick={downloadChecklist}
                      type="button"
                    >
                      {t("downloadText")}
                    </button>
                  </div>
                </div>

                {analysis.documents.length ? (
                  <ul className="mt-5 space-y-3">
                    {analysis.documents.map((item) => (
                      <li
                        className="flex items-start gap-3 rounded-2xl border border-[#e7eee9] p-4"
                        key={item.document}
                      >
                        <input
                          aria-label={t("markReady", { document: item.document })}
                          checked={Boolean(checkedDocuments[item.document])}
                          className="mt-1 size-4 shrink-0 accent-[#0b6e3f]"
                          disabled={Boolean(savingDocumentNames[item.document])}
                          onChange={() => toggleDocument(item.document)}
                          type="checkbox"
                        />
                        <div>
                          <p
                            className={`text-sm font-bold ${
                              checkedDocuments[item.document]
                                ? "text-[#829187] line-through"
                                : "text-[#294a35]"
                            }`}
                          >
                            {item.document}
                          </p>
                          <p className="mt-1 text-sm leading-6 text-[#738579]">
                            {item.tip_roman_urdu}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-5 rounded-xl bg-[#f7faf8] p-4 text-sm text-[#738579]">
                    {t("noDocuments")}
                  </p>
                )}
              </section>
            ) : null}
          </div>

          <aside className="min-w-0 self-start overflow-hidden rounded-3xl border border-[#dce8df] bg-white shadow-[0_16px_46px_-32px_rgba(7,48,29,0.5)] lg:sticky lg:top-6">
            <div className="bg-[#0b6e3f] px-5 py-5 text-white">
              <div className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-white/15 text-[#f2b705]">
                  <LeafMark className="size-7" />
                </span>
                <div>
                  <h2 className="font-bold">{t("chatTitle")}</h2>
                  <p className="mt-0.5 text-xs text-white/75">{t("chatSubtitle")}</p>
                </div>
                <span className="ml-auto size-2.5 rounded-full bg-[#a9e3b8] ring-4 ring-white/10" />
              </div>
            </div>

            <div
              aria-live="polite"
              className="flex min-h-56 max-h-[440px] min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto bg-[#f8fbf9] p-4"
            >
              {!analysis ? (
                <div className="my-auto rounded-2xl border border-dashed border-[#d6e5da] bg-white p-4 text-center">
                  <p className="text-sm font-semibold text-[#45634f]">{t("guideIntro")}</p>
                  <p className="mt-1 text-xs leading-5 text-[#849389]">
                    {t("guideIntroDetail")}
                  </p>
                </div>
              ) : chatMessages.length ? (
                chatMessages.map((message, index) => (
                  <div
                    className={`min-w-0 max-w-[92%] whitespace-pre-line [overflow-wrap:anywhere] rounded-2xl px-4 py-3 text-sm leading-6 ${
                      message.role === "user"
                        ? "self-end rounded-br-md bg-[#0b6e3f] text-white"
                        : "self-start rounded-bl-md border border-[#e6eee8] bg-white text-[#425b4a]"
                    }`}
                    key={`${message.role}-${index}`}
                  >
                    {message.role === "assistant"
                      ? renderChatContent(message.content)
                      : message.content}
                  </div>
                ))
              ) : (
                <div className="my-auto text-center text-sm text-[#829187]">
                  {t("profileReadyAsk")}
                </div>
              )}
              {isChatLoading ? (
                <div className="self-start rounded-2xl rounded-bl-md border border-[#e6eee8] bg-white px-4 py-3 text-sm text-[#71867a]">
                  {t("thinking")}
                </div>
              ) : null}
            </div>

            {chatError ? (
              <p className="mx-4 mt-3 text-xs leading-5 text-red-700" role="alert">
                {chatError}
              </p>
            ) : null}
            <form
              className="border-t border-[#e8efe9] p-3"
              onSubmit={(event) => {
                event.preventDefault();
                void sendChatMessage(chatDraft);
              }}
            >
              <div className="flex items-center gap-2 rounded-2xl border border-[#dfe9e2] bg-white p-1.5 focus-within:border-[#78a98a] focus-within:ring-2 focus-within:ring-[#0b6e3f]/10">
                <input
                  className="min-w-0 flex-1 border-0 bg-transparent px-2 py-2 text-sm text-[#23412e] outline-none placeholder:text-[#9aa89e] focus:ring-0"
                  disabled={!analysis || isChatLoading}
                  onChange={(event) => setChatDraft(event.target.value)}
                  dir="auto"
                  placeholder={t("chatPlaceholder")}
                  value={chatDraft}
                />
                <button
                  aria-label={isListening ? t("stopVoiceInput") : t("voiceInput")}
                  className={`flex size-9 shrink-0 items-center justify-center rounded-xl transition ${
                    isListening
                      ? "bg-[#fff1d2] text-[#a06b00]"
                      : "text-[#668171] hover:bg-[#f1f7f3]"
                  }`}
                  disabled={!analysis || isChatLoading}
                  onClick={startVoiceInput}
                  type="button"
                >
                  <MicrophoneIcon active={isListening} />
                </button>
                <button
                  aria-label={t("sendMessage")}
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#0b6e3f] text-white transition hover:bg-[#085a33] disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={!analysis || !chatDraft.trim() || isChatLoading}
                  type="submit"
                >
                  <svg aria-hidden="true" className="size-4" fill="none" viewBox="0 0 20 20">
                    <path d="M3 10h13m-5-5 5 5-5 5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
                  </svg>
                </button>
              </div>
              <p className="mt-2 px-1 text-[10px] leading-4 text-[#91a096]">
                {t("guidanceGrounding")}
              </p>
            </form>
          </aside>
        </div>

        <footer className="mt-10 flex flex-col justify-between gap-2 border-t border-[#dfe9e2] pt-5 text-xs text-[#7b8d81] sm:flex-row sm:items-center">
          <span>{t("footerMade")}</span>
          <span>{t("verifyDeadline")}</span>
        </footer>
      </div>
      {isAuthModalOpen ? (
        <AuthModal
          language={preferredLanguage}
          onClose={() => setIsAuthModalOpen(false)}
        />
      ) : null}
    </main>
  );
}

export default Home;
