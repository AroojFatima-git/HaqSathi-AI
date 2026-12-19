"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";

import { supabase } from "@/lib/supabase";

const CSV_HEADERS = [
  "id",
  "name",
  "category",
  "province",
  "education_levels",
  "gender",
  "min_age",
  "max_age",
  "max_income_pkr",
  "min_marks_pct",
  "required_flags",
  "documents",
  "description_en",
  "description_urdu",
  "official_url",
  "deadline_status",
] as const;

type SchemeRecord = {
  id: string;
  name: string;
  category: string | null;
  province: string | null;
  education_levels: string[];
  gender: string | null;
  min_age: number | null;
  max_age: number | null;
  max_income_pkr: number | null;
  min_marks_pct: number | null;
  required_flags: string[];
  documents: string[];
  description_en: string | null;
  description_urdu: string | null;
  official_url: string | null;
  deadline_status: string | null;
};

type CsvPreviewRow = {
  rowNumber: number;
  scheme: SchemeRecord;
  warnings: string[];
};

type EditDraft = {
  deadline_status: string;
  official_url: string;
  max_income_pkr: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value));
}

function isSchemeRecord(value: unknown): value is SchemeRecord {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    isNullableString(value.category) &&
    isNullableString(value.province) &&
    isStringArray(value.education_levels) &&
    isNullableString(value.gender) &&
    isNullableNumber(value.min_age) &&
    isNullableNumber(value.max_age) &&
    isNullableNumber(value.max_income_pkr) &&
    isNullableNumber(value.min_marks_pct) &&
    isStringArray(value.required_flags) &&
    isStringArray(value.documents) &&
    isNullableString(value.description_en) &&
    isNullableString(value.description_urdu) &&
    isNullableString(value.official_url) &&
    isNullableString(value.deadline_status)
  );
}

function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let closedQuote = false;

  function finishField() {
    row.push(field);
    field = "";
    closedQuote = false;
  }

  function finishRow() {
    finishField();
    rows.push(row);
    row = [];
  }

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          closedQuote = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (closedQuote && character !== "," && character !== "\r" && character !== "\n") {
      if (character === " " || character === "\t") continue;
      throw new Error("Unexpected text after a quoted CSV value.");
    }

    if (character === "," ) {
      finishField();
    } else if (character === "\r" || character === "\n") {
      finishRow();
      if (character === "\r" && source[index + 1] === "\n") index += 1;
    } else if (character === '"') {
      if (field.length !== 0) {
        throw new Error("A quote appeared inside an unquoted CSV value.");
      }
      inQuotes = true;
    } else {
      field += character;
    }
  }

  if (inQuotes) throw new Error("The CSV ends inside a quoted value.");
  if (field.length > 0 || row.length > 0 || closedQuote) finishRow();
  return rows;
}

function splitList(value: string): string[] {
  return value
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);
}

function nullableText(value: string): string | null {
  return value.trim() || null;
}

function parseNumericCell(
  value: string,
  fieldName: string,
  warnings: string[],
  integer: boolean,
): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const parsed = Number(trimmed);
  if (
    !Number.isFinite(parsed) ||
    (integer && !Number.isSafeInteger(parsed))
  ) {
    warnings.push(`${fieldName} must be a ${integer ? "whole number" : "number"}.`);
    return null;
  }
  return parsed;
}

function makePreviewRow(cells: string[], rowNumber: number): CsvPreviewRow {
  const warnings: string[] = [];
  if (cells.length !== CSV_HEADERS.length) {
    warnings.push(
      `Expected ${CSV_HEADERS.length} columns but found ${cells.length}.`,
    );
  }
  const values = Object.fromEntries(
    CSV_HEADERS.map((header, index) => [header, (cells[index] ?? "").trim()]),
  ) as Record<(typeof CSV_HEADERS)[number], string>;

  const id = values.id;
  const name = values.name;
  if (!id) warnings.push("Missing required id.");
  if (!name) warnings.push("Missing required name.");

  const minAge = parseNumericCell(values.min_age, "min_age", warnings, true);
  const maxAge = parseNumericCell(values.max_age, "max_age", warnings, true);
  const maxIncome = parseNumericCell(
    values.max_income_pkr,
    "max_income_pkr",
    warnings,
    true,
  );
  const minMarks = parseNumericCell(
    values.min_marks_pct,
    "min_marks_pct",
    warnings,
    false,
  );
  if (minAge !== null && (minAge < 0 || minAge > 120)) {
    warnings.push("min_age must be between 0 and 120.");
  }
  if (maxAge !== null && (maxAge < 0 || maxAge > 120)) {
    warnings.push("max_age must be between 0 and 120.");
  }
  if (minAge !== null && maxAge !== null && minAge > maxAge) {
    warnings.push("min_age cannot be greater than max_age.");
  }
  if (maxIncome !== null && maxIncome < 0) {
    warnings.push("max_income_pkr cannot be negative.");
  }
  if (minMarks !== null && (minMarks < 0 || minMarks > 100)) {
    warnings.push("min_marks_pct must be between 0 and 100.");
  }

  return {
    rowNumber,
    warnings,
    scheme: {
      id,
      name,
      category: nullableText(values.category),
      province: nullableText(values.province),
      education_levels: splitList(values.education_levels),
      gender: nullableText(values.gender),
      min_age: minAge,
      max_age: maxAge,
      max_income_pkr: maxIncome,
      min_marks_pct: minMarks,
      required_flags: splitList(values.required_flags),
      documents: splitList(values.documents),
      description_en: nullableText(values.description_en),
      description_urdu: nullableText(values.description_urdu),
      official_url: nullableText(values.official_url),
      deadline_status: nullableText(values.deadline_status),
    },
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

async function fetchSchemes(
  client: NonNullable<typeof supabase>,
): Promise<SchemeRecord[]> {
  const { data, error } = await client
    .from("schemes")
    .select("*")
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);

  const rows: SchemeRecord[] = [];
  for (const row of data ?? []) {
    if (!isSchemeRecord(row)) {
      throw new Error("The schemes table returned a row with an unexpected shape.");
    }
    rows.push(row);
  }
  return rows;
}

export default function AdminPage() {
  const [access, setAccess] = useState<"checking" | "allowed" | "denied">("checking");
  const [accessMessage, setAccessMessage] = useState("");
  const [schemes, setSchemes] = useState<SchemeRecord[]>([]);
  const [tableError, setTableError] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [csvFileName, setCsvFileName] = useState("");
  const [previewRows, setPreviewRows] = useState<CsvPreviewRow[]>([]);
  const [csvError, setCsvError] = useState("");
  const [uploadMessage, setUploadMessage] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [editingScheme, setEditingScheme] = useState<SchemeRecord | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft>({
    deadline_status: "",
    official_url: "",
    max_income_pkr: "",
  });
  const [editError, setEditError] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [deletingSchemeId, setDeletingSchemeId] = useState("");

  useEffect(() => {
    const client = supabase;
    let active = true;

    if (!client) {
      setAccess("denied");
      setAccessMessage("Supabase authentication is not configured.");
      return () => {
        active = false;
      };
    }

    void (async () => {
      const {
        data: { user },
        error: authError,
      } = await client.auth.getUser();
      if (!active) return;
      if (authError || !user) {
        setAccess("denied");
        setAccessMessage(
          authError ? "Unable to verify your sign-in." : "Please sign in with an admin account.",
        );
        return;
      }

      const { data: profile, error: profileError } = await client
        .from("user_profiles")
        .select("is_admin")
        .eq("user_id", user.id)
        .maybeSingle();
      if (!active) return;
      if (profileError || profile?.is_admin !== true) {
        setAccess("denied");
        setAccessMessage(
          profileError ? "Unable to verify admin permissions." : "Your account is not an administrator.",
        );
        return;
      }

      setAccess("allowed");
      try {
        const rows = await fetchSchemes(client);
        if (active) setSchemes(rows);
      } catch (error) {
        if (active) setTableError(`Could not load schemes: ${errorText(error)}`);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const categories = useMemo(
    () =>
      Array.from(
        new Set(
          schemes
            .map((scheme) => scheme.category)
            .filter((category): category is string => Boolean(category)),
        ),
      ).sort((left, right) => left.localeCompare(right)),
    [schemes],
  );

  const visibleSchemes = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return schemes.filter((scheme) => {
      const matchesSearch =
        !normalizedSearch ||
        scheme.id.toLowerCase().includes(normalizedSearch) ||
        scheme.name.toLowerCase().includes(normalizedSearch);
      const matchesCategory =
        categoryFilter === "All" || scheme.category === categoryFilter;
      return matchesSearch && matchesCategory;
    });
  }, [schemes, search, categoryFilter]);

  const warningCount = previewRows.reduce(
    (total, row) => total + row.warnings.length,
    0,
  );

  function handleCsvFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setCsvError("");
    setUploadMessage("");
    setPreviewRows([]);
    setCsvFileName(file?.name ?? "");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setCsvError("Choose a .csv file.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setCsvError("CSV files must be 10 MB or smaller.");
      return;
    }

    void file
      .text()
      .then((text) => {
        const parsedRows = parseCsv(text);
        const [headers, ...dataRows] = parsedRows;
        if (
          !headers ||
          headers.length !== CSV_HEADERS.length ||
          !CSV_HEADERS.every((header, index) => headers[index]?.trim() === header)
        ) {
          throw new Error(
            `Headers must match exactly, in this order: ${CSV_HEADERS.join(",")}`,
          );
        }

        const rows = dataRows
          .filter((row) => row.some((cell) => cell.trim() !== ""))
          .map((row, index) => makePreviewRow(row, index + 2));
        const idCounts = new Map<string, number>();
        for (const row of rows) {
          if (row.scheme.id) {
            idCounts.set(row.scheme.id, (idCounts.get(row.scheme.id) ?? 0) + 1);
          }
        }
        for (const row of rows) {
          if (row.scheme.id && (idCounts.get(row.scheme.id) ?? 0) > 1) {
            row.warnings.push(`Duplicate id "${row.scheme.id}" in this file.`);
          }
        }
        setPreviewRows(rows);
        if (!rows.length) setCsvError("The CSV contains a header but no data rows.");
      })
      .catch((error: unknown) => setCsvError(errorText(error)));
  }

  async function pushCsv() {
    const client = supabase;
    if (!client || !previewRows.length || warningCount > 0 || isUploading) return;

    setIsUploading(true);
    setCsvError("");
    setUploadMessage("");
    const { error } = await client
      .from("schemes")
      .upsert(
        previewRows.map((row) => row.scheme),
        { onConflict: "id" },
      );
    if (error) {
      setCsvError(`Upload failed: ${error.message}`);
      setIsUploading(false);
      return;
    }

    setUploadMessage(`Upserted ${previewRows.length} scheme rows from ${csvFileName}.`);
    setPreviewRows([]);
    try {
      setSchemes(await fetchSchemes(client));
    } catch (refreshError) {
      setTableError(`Upload succeeded, but the table could not be refreshed: ${errorText(refreshError)}`);
    } finally {
      setIsUploading(false);
    }
  }

  function beginEdit(scheme: SchemeRecord) {
    setEditingScheme(scheme);
    setEditDraft({
      deadline_status: scheme.deadline_status ?? "",
      official_url: scheme.official_url ?? "",
      max_income_pkr:
        scheme.max_income_pkr === null ? "" : String(scheme.max_income_pkr),
    });
    setEditError("");
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = supabase;
    if (!client || !editingScheme || isSavingEdit) return;

    const incomeText = editDraft.max_income_pkr.trim();
    const income = incomeText ? Number(incomeText) : null;
    if (income !== null && (!Number.isSafeInteger(income) || income < 0)) {
      setEditError("Maximum income must be a non-negative whole number.");
      return;
    }

    setIsSavingEdit(true);
    setEditError("");
    const changes = {
      deadline_status: editDraft.deadline_status.trim() || null,
      official_url: editDraft.official_url.trim() || null,
      max_income_pkr: income,
    };
    const { error } = await client
      .from("schemes")
      .update(changes)
      .eq("id", editingScheme.id);
    if (error) {
      setEditError(`Could not update this scheme: ${error.message}`);
      setIsSavingEdit(false);
      return;
    }

    setSchemes((current) =>
      current.map((scheme) =>
        scheme.id === editingScheme.id ? { ...scheme, ...changes } : scheme,
      ),
    );
    setEditingScheme(null);
    setIsSavingEdit(false);
  }

  async function deleteScheme(scheme: SchemeRecord) {
    const client = supabase;
    if (!client || deletingSchemeId) return;
    if (!window.confirm(`Delete "${scheme.name}"? This cannot be undone.`)) return;

    setDeletingSchemeId(scheme.id);
    setTableError("");
    const { error } = await client.from("schemes").delete().eq("id", scheme.id);
    if (error) {
      setTableError(`Could not delete "${scheme.name}": ${error.message}`);
      setDeletingSchemeId("");
      return;
    }
    setSchemes((current) => current.filter((row) => row.id !== scheme.id));
    setDeletingSchemeId("");
  }

  if (access === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f8f5] px-5 text-[#173525]">
        <p role="status">Verifying administrator access…</p>
      </main>
    );
  }

  if (access === "denied") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f4f8f5] px-5 text-[#173525]">
        <section className="w-full max-w-md rounded-3xl border border-[#e1ebe4] bg-white p-8 text-center shadow-sm">
          <h1 className="text-2xl font-bold">Access Denied</h1>
          <p className="mt-3 text-sm leading-6 text-[#738579]">
            {accessMessage || "You do not have permission to access this page."}
          </p>
          <a
            className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-[#0b6e3f] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#085a33]"
            href="/"
          >
            Back to HaqSathi
          </a>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f4f8f5] px-4 py-8 text-[#173525] sm:px-7">
      <div className="mx-auto max-w-7xl space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#0b6e3f]">
              HaqSathi AI
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">Admin Dashboard</h1>
            <p className="mt-2 text-sm text-[#738579]">
              Manage the public schemes catalogue. Changes are protected by Supabase RLS.
            </p>
          </div>
          <a
            className="rounded-xl border border-[#dce8df] bg-white px-4 py-2.5 text-sm font-semibold text-[#42634e] hover:bg-[#f8fbf9]"
            href="/"
          >
            Back to HaqSathi
          </a>
        </header>

        <section className="rounded-3xl border border-[#e1ebe4] bg-white p-5 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">CSV Upload</h2>
              <p className="mt-1 max-w-3xl text-sm leading-6 text-[#738579]">
                Upload a comma-separated UTF-8 CSV using the exact required header order.
                List fields use semicolons. Any validation warning blocks the upload.
              </p>
            </div>
            <span className="rounded-full bg-[#edf6ef] px-3 py-1 text-xs font-bold text-[#0b6e3f]">
              {previewRows.length} preview rows
            </span>
          </div>

          <label className="mt-5 block text-sm font-semibold text-[#294a35]" htmlFor="scheme-csv">
            Choose a .csv file
          </label>
          <input
            accept=".csv,text/csv"
            className="mt-2 block w-full max-w-xl rounded-xl border border-[#dce8df] bg-white px-3 py-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[#edf6ef] file:px-3 file:py-2 file:font-semibold file:text-[#0b6e3f]"
            id="scheme-csv"
            onChange={handleCsvFile}
            type="file"
          />
          {csvFileName ? (
            <p className="mt-2 text-xs text-[#738579]">Selected: {csvFileName}</p>
          ) : null}
          {csvError ? (
            <p className="mt-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
              {csvError}
            </p>
          ) : null}
          {uploadMessage ? (
            <p className="mt-3 rounded-xl bg-[#edf6ef] px-4 py-3 text-sm text-[#245737]" role="status">
              {uploadMessage}
            </p>
          ) : null}

          {previewRows.length ? (
            <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p
                  className={`text-sm font-semibold ${
                    warningCount ? "text-amber-800" : "text-[#0b6e3f]"
                  }`}
                >
                  {warningCount
                    ? `${warningCount} validation warning${warningCount === 1 ? "" : "s"}`
                    : "All rows passed validation."}
                </p>
                <button
                  className="min-h-11 rounded-xl bg-[#0b6e3f] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#085a33] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={warningCount > 0 || isUploading}
                  onClick={() => void pushCsv()}
                  type="button"
                >
                  {isUploading ? "Uploading…" : "Push / Upsert to Database"}
                </button>
              </div>
              <div className="mt-4 max-h-[28rem] overflow-auto rounded-2xl border border-[#e3ece5]">
                <table className="min-w-full divide-y divide-[#e7eee9] text-left text-sm">
                  <thead className="sticky top-0 bg-[#f7faf8] text-xs uppercase tracking-wide text-[#71867a]">
                    <tr>
                      <th className="px-3 py-3">Row</th>
                      <th className="px-3 py-3">ID</th>
                      <th className="px-3 py-3">Name</th>
                      <th className="px-3 py-3">Category</th>
                      <th className="px-3 py-3">Province</th>
                      <th className="min-w-64 px-3 py-3">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#edf2ee]">
                    {previewRows.map((row) => (
                      <tr className="align-top" key={`${row.rowNumber}-${row.scheme.id}`}>
                        <td className="whitespace-nowrap px-3 py-3 text-[#829187]">{row.rowNumber}</td>
                        <td className="px-3 py-3 font-mono text-xs">{row.scheme.id || "—"}</td>
                        <td className="min-w-48 px-3 py-3">{row.scheme.name || "—"}</td>
                        <td className="px-3 py-3">{row.scheme.category || "—"}</td>
                        <td className="px-3 py-3">{row.scheme.province || "—"}</td>
                        <td className="min-w-64 px-3 py-3 text-xs">
                          {row.warnings.length ? (
                            <ul className="list-inside list-disc space-y-1 text-amber-800">
                              {row.warnings.map((warning) => (
                                <li key={warning}>{warning}</li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-[#0b6e3f]">Valid</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>

        <section className="rounded-3xl border border-[#e1ebe4] bg-white p-5 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold">Current Schemes</h2>
              <p className="mt-1 text-sm text-[#738579]">
                {schemes.length} schemes in the Supabase table
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <label className="sr-only" htmlFor="scheme-search">Search schemes</label>
              <input
                className="min-h-10 rounded-xl border border-[#dce8df] px-3 py-2 text-sm outline-none focus:border-[#78a98a] focus:ring-2 focus:ring-[#0b6e3f]/10"
                id="scheme-search"
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name or ID"
                value={search}
              />
              <label className="sr-only" htmlFor="scheme-category">Filter by category</label>
              <select
                className="min-h-10 rounded-xl border border-[#dce8df] bg-white px-3 py-2 text-sm outline-none focus:border-[#78a98a] focus:ring-2 focus:ring-[#0b6e3f]/10"
                id="scheme-category"
                onChange={(event) => setCategoryFilter(event.target.value)}
                value={categoryFilter}
              >
                <option value="All">All categories</option>
                {categories.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </div>
          </div>

          {tableError ? (
            <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
              {tableError}
            </p>
          ) : null}
          <div className="mt-5 overflow-x-auto rounded-2xl border border-[#e3ece5]">
            <table className="min-w-full divide-y divide-[#e7eee9] text-left text-sm">
              <thead className="bg-[#f7faf8] text-xs uppercase tracking-wide text-[#71867a]">
                <tr>
                  <th className="px-4 py-3">Scheme</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Province</th>
                  <th className="px-4 py-3">Deadline</th>
                  <th className="px-4 py-3">Max income (PKR)</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf2ee]">
                {visibleSchemes.map((scheme) => (
                  <tr key={scheme.id}>
                    <td className="min-w-52 px-4 py-3">
                      <p className="font-semibold text-[#294a35]">{scheme.name}</p>
                      <p className="mt-1 font-mono text-xs text-[#829187]">{scheme.id}</p>
                    </td>
                    <td className="px-4 py-3">{scheme.category || "—"}</td>
                    <td className="px-4 py-3">{scheme.province || "—"}</td>
                    <td className="px-4 py-3">{scheme.deadline_status || "—"}</td>
                    <td className="px-4 py-3">
                      {scheme.max_income_pkr?.toLocaleString("en-PK") ?? "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex gap-2">
                        <button
                          className="rounded-lg border border-[#cbded0] px-3 py-2 text-xs font-bold text-[#0b6e3f] hover:bg-[#edf6ef]"
                          onClick={() => beginEdit(scheme)}
                          type="button"
                        >
                          Edit
                        </button>
                        <button
                          className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"
                          disabled={Boolean(deletingSchemeId)}
                          onClick={() => void deleteScheme(scheme)}
                          type="button"
                        >
                          {deletingSchemeId === scheme.id ? "Deleting…" : "Delete"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!visibleSchemes.length ? (
                  <tr>
                    <td className="px-4 py-8 text-center text-sm text-[#829187]" colSpan={6}>
                      {schemes.length ? "No schemes match these filters." : "No schemes found."}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {editingScheme ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#07301d]/55 p-4">
          <section
            aria-labelledby="edit-scheme-heading"
            aria-modal="true"
            className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl"
            role="dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs text-[#829187]">{editingScheme.id}</p>
                <h2 className="mt-1 text-xl font-bold" id="edit-scheme-heading">
                  Edit {editingScheme.name}
                </h2>
              </div>
              <button
                aria-label="Close edit dialog"
                className="rounded-lg px-3 py-1 text-xl text-[#668171] hover:bg-[#f1f7f3]"
                onClick={() => setEditingScheme(null)}
                type="button"
              >
                ×
              </button>
            </div>
            <form className="mt-5 space-y-4" onSubmit={(event) => void saveEdit(event)}>
              <label className="block text-sm font-semibold text-[#294a35]">
                Deadline status
                <input
                  className="mt-2 min-h-11 w-full rounded-xl border border-[#dce8df] px-3 py-2 font-normal outline-none focus:border-[#78a98a] focus:ring-2 focus:ring-[#0b6e3f]/10"
                  onChange={(event) =>
                    setEditDraft({ ...editDraft, deadline_status: event.target.value })
                  }
                  value={editDraft.deadline_status}
                />
              </label>
              <label className="block text-sm font-semibold text-[#294a35]">
                Official URL
                <input
                  className="mt-2 min-h-11 w-full rounded-xl border border-[#dce8df] px-3 py-2 font-normal outline-none focus:border-[#78a98a] focus:ring-2 focus:ring-[#0b6e3f]/10"
                  onChange={(event) =>
                    setEditDraft({ ...editDraft, official_url: event.target.value })
                  }
                  type="url"
                  value={editDraft.official_url}
                />
              </label>
              <label className="block text-sm font-semibold text-[#294a35]">
                Maximum income (PKR)
                <input
                  className="mt-2 min-h-11 w-full rounded-xl border border-[#dce8df] px-3 py-2 font-normal outline-none focus:border-[#78a98a] focus:ring-2 focus:ring-[#0b6e3f]/10"
                  min="0"
                  onChange={(event) =>
                    setEditDraft({ ...editDraft, max_income_pkr: event.target.value })
                  }
                  step="1"
                  type="number"
                  value={editDraft.max_income_pkr}
                />
              </label>
              {editError ? (
                <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
                  {editError}
                </p>
              ) : null}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  className="min-h-10 rounded-xl border border-[#dce8df] px-4 py-2 text-sm font-semibold text-[#526c5b]"
                  onClick={() => setEditingScheme(null)}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className="min-h-10 rounded-xl bg-[#0b6e3f] px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                  disabled={isSavingEdit}
                  type="submit"
                >
                  {isSavingEdit ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </main>
  );
}
