import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { BookOpen, Cake, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Image, Languages, List, MessageCircle, NotebookPen, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createBirthday, deleteBirthday as removeBirthdayRow, listBirthdays, updateBirthday, type Birthday } from "@/family/db";
import { copy, detectLanguage, languageOptions, localeFor, type Language } from "@/i18n";
import ChatTab from "@/chat/ChatTab";
import PhotoTab from "@/photos/PhotoTab";
import NotesTab from "@/family/NotesTab";
import RecipesTab from "@/family/RecipesTab";

type ModalState = { mode: "create" } | { mode: "edit"; birthday: Birthday };
type ViewMode = "list" | "calendar" | "chat" | "photos" | "notes" | "recipes";
type CalendarMonth = { year: number; month: number };

function formatDateInput(value: string) {
  const cleaned = value.replace(/[^\d.]/g, "").slice(0, 10);
  if (cleaned.includes(".")) {
    const parts = cleaned.split(".");
    const day = (parts[0] ?? "").slice(0, 2);
    const month = (parts[1] ?? "").slice(0, 2);
    const year = (parts[2] ?? "").slice(0, 4);
    return [day, month, year].join(".").replace(/\.$/, parts.length > 2 ? "." : "");
  }
  const digits = cleaned.replace(/\D/g, "").slice(0, 8);
  let formatted = digits.slice(0, 2);
  if (digits.length > 2) formatted += `.${digits.slice(2, 4)}`;
  if (digits.length > 4) formatted += `.${digits.slice(4)}`;
  return formatted;
}

function normalizeDateInput(value: string) {
  const parts = value.split(".");
  if (parts.length >= 2) {
    const day = (parts[0] ?? "").padStart(2, "0");
    const month = (parts[1] ?? "").padStart(2, "0");
    const year = (parts[2] ?? "").slice(0, 4);
    return year ? `${day}.${month}.${year}` : `${day}.${month}`;
  }
  return formatDateInput(value);
}

function parseDateInput(value: string) {
  const raw = value.trim();
  const parts = raw.includes(".") ? raw.split(".") : [];
  const digits = raw.replace(/\D/g, "");
  const dayText = parts.length >= 2 ? parts[0] : digits.slice(0, 2);
  const monthText = parts.length >= 2 ? parts[1] : digits.slice(2, 4);
  const yearText = parts.length >= 3 ? parts[2] : digits.slice(4, 8);
  if (!dayText || !monthText || (parts.length >= 3 && yearText.length !== 4 && yearText.length !== 0)) return null;
  if (parts.length < 2 && yearText.length !== 0 && yearText.length !== 4) return null;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = yearText ? Number(yearText) : 0;
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(2000, month, 0)).getUTCDate()) return null;
  if (year && (year < 1900 || year > new Date().getFullYear())) return null;
  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

function berlinToday() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return {
    year: Number(parts.find(part => part.type === "year")?.value),
    month: Number(parts.find(part => part.type === "month")?.value),
    day: Number(parts.find(part => part.type === "day")?.value),
  };
}


function berlinOffsetMs() {
  const now = new Date();
  const berlinStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (t: string) => Number(berlinStr.find(p => p.type === t)?.value ?? 0);
  const berlinAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") === 24 ? 0 : get("hour"), get("minute"), get("second"));
  return berlinAsUtc - now.getTime();
}

function countdownToBirthday(info: ReturnType<typeof dateInfo>, nowMs: number) {
  const offset = berlinOffsetMs();
  const targetUtc = Date.UTC(info.occurrenceYear, info.month - 1, info.day, 0, 0, 0) - offset;
  const diff = Math.max(0, targetUtc - nowMs);
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);
  return { days, hours, minutes, seconds };
}

function dateInfo(date: string) {
  const [, monthText, dayText] = date.split("-");
  const month = Number(monthText);
  const day = Number(dayText);
  const birthYear = Number(date.slice(0, 4)) || null;
  const today = berlinToday();
  let occurrenceYear = today.year;
  while (true) {
    const validYear = day <= new Date(Date.UTC(occurrenceYear, month, 0)).getUTCDate();
    const afterToday = occurrenceYear > today.year || occurrenceYear === today.year && (month > today.month || month === today.month && day >= today.day);
    if (validYear && afterToday) break;
    occurrenceYear += 1;
  }
  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);
  const nextUtc = Date.UTC(occurrenceYear, month - 1, day);
  const days = Math.round((nextUtc - todayUtc) / 86400000);
  return { month, day, birthYear, occurrenceYear, days };
}

function pluralDays(value: number, language: Language, tr: (typeof copy)[Language]) {
  const mod10 = value % 10;
  const mod100 = value % 100;
  if (language === "uk") {
    if (mod10 === 1 && mod100 !== 11) return tr.daysOne;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return tr.daysFew;
    return tr.daysMany;
  }
  if (mod10 === 1 && mod100 !== 11) return tr.daysOne;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return tr.daysFew;
  return tr.daysMany;
}

function whenText(info: ReturnType<typeof dateInfo>, language: Language, tr: (typeof copy)[Language]) {
  const age = info.birthYear ? tr.age(info.occurrenceYear - info.birthYear) : "";
  if (info.days === 0) return `${tr.today}${info.birthYear ? tr.todayAge(info.occurrenceYear - info.birthYear) : ""}`;
  if (info.days === 1) return `${tr.tomorrow}${age}`;
  return `${tr.inDays} ${info.days} ${pluralDays(info.days, language, tr)}${age}`;
}

function displayDate(info: ReturnType<typeof dateInfo>, tr: (typeof copy)[Language]) {
  return `${info.day} ${tr.monthsFull[info.month - 1]}${info.birthYear ? ` ${info.birthYear}` : ""}`;
}

function monthTitle(month: CalendarMonth, language: Language) {
  const locale = localeFor(language);
  const title = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(new Date(Date.UTC(month.year, month.month - 1, 1)));
  return title.charAt(0).toLocaleUpperCase(locale) + title.slice(1);
}

function calendarCells(month: CalendarMonth) {
  const firstWeekday = (new Date(Date.UTC(month.year, month.month - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(month.year, month.month, 0)).getUTCDate();
  return Array.from({ length: firstWeekday + daysInMonth }, (_, index) => index < firstWeekday ? null : index - firstWeekday + 1);
}

function dayKey(year: number, month: number, day: number) {
  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

export default function Home() {
  const [language, setLanguage] = useState<Language>(detectLanguage);
  const [languageOpen, setLanguageOpen] = useState(false);
  const tr = copy[language];
  const [view, setView] = useState<ViewMode>(() => new URLSearchParams(window.location.search).get("view") === "chat" ? "chat" : "list");
  const today = berlinToday();
  const [calendarMonth, setCalendarMonth] = useState<CalendarMonth>({ year: today.year, month: today.month });
  const [selectedDay, setSelectedDay] = useState<string | null>(dayKey(today.year, today.month, today.day));
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<ModalState | null>(null);
  const [name, setName] = useState("");
  const [dateInput, setDateInput] = useState("");
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [alertDismissed, setAlertDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    const t = berlinToday();
    return Boolean(window.localStorage.getItem(`birthdays-alert-${dayKey(t.year, t.month, t.day)}`));
  });
  const [whatsNewOpen, setWhatsNewOpen] = useState(() => typeof window !== "undefined" && !window.localStorage.getItem("birthdays-release-2026-12-20-notes-recipes"));

  useEffect(() => {
    window.localStorage.setItem("birthdays-language", language);
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const birthdaysQuery = useQuery({ queryKey: ["birthdays"], queryFn: listBirthdays, refetchInterval: 5000, staleTime: 2000 });
  const createMutation = useMutation({ mutationFn: createBirthday, onSuccess: () => birthdaysQuery.refetch() });
  const updateMutation = useMutation({ mutationFn: updateBirthday, onSuccess: () => birthdaysQuery.refetch() });
  const removeMutation = useMutation({ mutationFn: (input: { id: number }) => removeBirthdayRow(input.id), onSuccess: () => birthdaysQuery.refetch() });

  const items = (birthdaysQuery.data ?? []) as Birthday[];
  const upcomingCount = useMemo(() => items.reduce((count, item) => count + (dateInfo(item.birthDate).days <= 7 ? 1 : 0), 0), [items]);
  const urgentBirthdays = useMemo(
    () => items.map(item => ({ item, info: dateInfo(item.birthDate) })).filter(row => row.info.days === 0 || row.info.days === 1).sort((a, b) => a.info.days - b.info.days),
    [items]
  );
  const nextUpcoming = useMemo(() => {
    const sorted = items.map(item => ({ item, info: dateInfo(item.birthDate) })).sort((a, b) => a.info.days - b.info.days);
    return sorted.find(row => row.info.days > 0) ?? null;
  }, [items]);
  const todayBirthdays = useMemo(() => urgentBirthdays.filter(row => row.info.days === 0), [urgentBirthdays]);
  const countdown = nextUpcoming ? countdownToBirthday(nextUpcoming.info, nowMs) : null;
  const dismissAlert = () => {
    const t = berlinToday();
    window.localStorage.setItem(`birthdays-alert-${dayKey(t.year, t.month, t.day)}`, "1");
    setAlertDismissed(true);
  };

  useEffect(() => {
    const appBadge = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    document.title = upcomingCount > 0 ? `(${upcomingCount}) ${tr.title}` : tr.title;
    const task = upcomingCount > 0 ? appBadge.setAppBadge?.(upcomingCount) : appBadge.clearAppBadge?.();
    if (task) void task.catch(() => undefined);
  }, [upcomingCount, tr.title]);

  const rows = useMemo(() => {
    const locale = localeFor(language);
    const term = query.trim().toLocaleLowerCase(locale);
    return items
      .map(item => ({ item, info: dateInfo(item.birthDate) }))
      .filter(row => !term || row.item.name.toLocaleLowerCase(locale).split(/\s+/).some(word => word.startsWith(term)) || row.item.name.toLocaleLowerCase(locale).startsWith(term))
      .sort((a, b) => a.info.days - b.info.days || a.item.name.localeCompare(b.item.name, language));
  }, [items, query, language]);

  const calendarDays = calendarCells(calendarMonth);
  const selectedBirthdays = selectedDay ? items.filter(item => item.birthDate.slice(5) === selectedDay.slice(5)) : [];
  const weekdays = language === "ru" ? ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] : language === "uk" ? ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"] : language === "de" ? ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  useEffect(() => {
    if (!modal) return;
    setName(modal.mode === "edit" ? modal.birthday.name : "");
    if (modal.mode === "edit") {
      const raw = modal.birthday.birthDate;
      setDateInput(raw.startsWith("0000-") ? `${raw.slice(8, 10)}.${raw.slice(5, 7)}` : `${raw.slice(8, 10)}.${raw.slice(5, 7)}.${raw.slice(0, 4)}`);
    } else {
      setDateInput("");
    }
    setError("");
  }, [modal]);

  const changeMonth = (offset: number) => {
    const next = new Date(Date.UTC(calendarMonth.year, calendarMonth.month - 1 + offset, 1));
    const nextMonth = { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1 };
    setCalendarMonth(nextMonth);
    setSelectedDay(dayKey(nextMonth.year, nextMonth.month, 1));
  };

  const closeModal = () => setModal(null);
  const closeWhatsNew = () => { window.localStorage.setItem("birthdays-release-2026-12-20-notes-recipes", "seen"); setWhatsNewOpen(false); };
  const saveBirthday = async () => {
    const birthDate = parseDateInput(dateInput);
    if (!name.trim()) return setError(tr.nameRequired);
    if (!birthDate) return setError(tr.dateInvalid);
    try {
      if (modal?.mode === "edit") await updateMutation.mutateAsync({ id: modal.birthday.id, name: name.trim(), birthDate });
      else await createMutation.mutateAsync({ name: name.trim(), birthDate });
      closeModal();
      setQuery("");
      toast.success(modal?.mode === "edit" ? tr.saved : tr.added);
    } catch (mutationError) {
      setError(mutationError instanceof Error ? mutationError.message : tr.loadError);
    }
  };

  const deleteBirthday = async (birthday: Birthday) => {
    if (!window.confirm(tr.deleteConfirm(birthday.name))) return;
    await removeMutation.mutateAsync({ id: birthday.id });
    toast.success(tr.deleted);
  };


  const winterLights = Array.from({ length: 18 }, (_, index) => index);
  const snowflakes = Array.from({ length: 42 }, (_, index) => index);
  const berlinSeason = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", month: "numeric", day: "numeric" }).formatToParts(new Date());
  const seasonMonth = Number(berlinSeason.find(part => part.type === "month")?.value);
  const winterEnabled = seasonMonth === 12 || seasonMonth === 1;

  return (
    <main className={`app-shell ${winterEnabled ? "winter-theme" : ""} ${view === "chat" ? "chat-mode" : ""}`}>
      {winterEnabled && <div className="winter-backdrop" aria-hidden="true">
        <div className="winter-sky" />
        <div className="winter-garland">{winterLights.map(index => <i key={index} style={{ "--light-index": index } as CSSProperties} />)}</div>
        <div className="winter-snow">{snowflakes.map(index => <i key={index} style={{ "--snow-index": index, "--snow-left": `${(index * 41 + 3) % 103}%` } as CSSProperties}>❄</i>)}</div>
        <div className="winter-tree winter-tree-left">🎄</div><div className="winter-tree winter-tree-right">🎄</div>
      </div>}
      {whatsNewOpen && <div className="whats-new-backdrop" role="presentation"><section className="whats-new-modal" role="dialog" aria-modal="true" aria-labelledby="whats-new-title"><div className="whats-new-icon">✨</div><span className="eyebrow">{tr.updateTitle}</span><h2 id="whats-new-title">{tr.updateTitle}</h2><p>{tr.updateIntro}</p><ul><li><NotebookPen size={18} />{tr.updateNotes}</li><li><BookOpen size={18} />{tr.updateRecipes}</li><li><span className="device-dot" />{tr.updateDevice}</li></ul><Button className="button whats-new-button" onClick={closeWhatsNew}>{tr.updateContinue}</Button></section></div>}
      {!whatsNewOpen && !alertDismissed && urgentBirthdays.length > 0 && (
        <div className="whats-new-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) dismissAlert(); }}>
          <section className="whats-new-modal birthday-alert-modal" role="dialog" aria-modal="true" aria-labelledby="birthday-alert-title">
            <div className="whats-new-icon alert-cake-icon"><Cake size={28} /></div>
            <span className="eyebrow">{tr.birthday}</span>
            <h2 id="birthday-alert-title">{tr.alertTitle}</h2>
            <ul className="birthday-alert-list">
              {urgentBirthdays.map(({ item, info }) => (
                <li key={item.id}>
                  <span className={`alert-day-chip ${info.days === 0 ? "today" : "tomorrow"}`}>
                    {info.days === 0 ? tr.alertToday : tr.alertTomorrow}
                  </span>
                  <strong>{item.name}</strong>
                  {info.birthYear ? <small>{info.days === 0 ? tr.todayAge(info.occurrenceYear - info.birthYear) : tr.age(info.occurrenceYear - info.birthYear).replace(/^,\s*/, "")}</small> : null}
                </li>
              ))}
            </ul>
            <Button className="button whats-new-button" onClick={dismissAlert}>{tr.alertButton}</Button>
          </section>
        </div>
      )}
      <div className={`app-wrap ${view === "chat" ? "chat-page" : ""}`}>
        <header className="app-header">
          <div>
            <div className="eyebrow"><span className="cake-mark">🎂</span> {tr.eyebrow}</div>
            <h1>{tr.title}</h1>
            <p className="subtitle">{tr.subtitle}</p>
          </div>
          <div className="header-actions">
            <button className="language-switch" onClick={() => setLanguageOpen(true)} aria-label={tr.switchLabel} title={tr.switchLabel}><Languages size={16} /><span>{language.toUpperCase()}</span></button>
          </div>
        </header>

        {languageOpen && <div className="language-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setLanguageOpen(false); }}><section className="language-modal" role="dialog" aria-modal="true" aria-labelledby="language-modal-title"><div className="language-modal-header"><div><span className="eyebrow"><Languages size={15} /> {tr.switchLabel}</span><h2 id="language-modal-title">{tr.switchLabel}</h2></div><button className="close-inline" onClick={() => setLanguageOpen(false)} aria-label={tr.close}><X size={19} /></button></div><div className="language-options">{(Object.keys(languageOptions) as Language[]).map(option => <button key={option} className={option === language ? "selected" : ""} onClick={() => { setLanguage(option); setLanguageOpen(false); }}><span className="language-code">{option.toUpperCase()}</span><span>{languageOptions[option]}</span>{option === language && <Check size={18} />}</button>)}</div></section></div>}

        <div className="view-tabs" role="tablist" aria-label={tr.title}>
          <button className={view === "list" ? "active" : ""} onClick={() => setView("list")} role="tab" aria-selected={view === "list"}><List size={16} /> {tr.listTab}{upcomingCount > 0 && <span className="tab-badge">{upcomingCount > 99 ? "99+" : upcomingCount}</span>}</button>
          <button className={view === "calendar" ? "active" : ""} onClick={() => setView("calendar")} role="tab" aria-selected={view === "calendar"}><CalendarDays size={16} /> {tr.calendarTab}</button>
          <button className={view === "chat" ? "active" : ""} onClick={() => setView("chat")} role="tab" aria-selected={view === "chat"}><MessageCircle size={16} /> {tr.chatTab}</button>
          <button className={view === "photos" ? "active" : ""} onClick={() => setView("photos")} role="tab" aria-selected={view === "photos"}><Image size={16} /> {tr.photosTab}</button>
          <button className={view === "notes" ? "active" : ""} onClick={() => setView("notes")} role="tab" aria-selected={view === "notes"}><NotebookPen size={16} /> {tr.notesTab}</button>
          <button className={view === "recipes" ? "active" : ""} onClick={() => setView("recipes")} role="tab" aria-selected={view === "recipes"}><BookOpen size={16} /> {tr.recipesTab}</button>
        </div>

        {view === "list" ? (
          <>
            {(todayBirthdays.length > 0 || (nextUpcoming && countdown)) && (
              <section className="countdown-card" aria-label={tr.countdownLabel}>
                {todayBirthdays.length > 0 && (
                  <div className="countdown-today-row">
                    <span>🎉</span>
                    <strong>{tr.countdownToday} {todayBirthdays.map(r => r.item.name).join(", ")}</strong>
                  </div>
                )}
                {nextUpcoming && countdown && (
                  <div className="countdown-body">
                    <div className="countdown-meta">
                      <span className="countdown-label"><Clock3 size={13} /> {tr.countdownLabel}</span>
                      <strong>{nextUpcoming.item.name}</strong>
                      <small>{displayDate(nextUpcoming.info, tr)}</small>
                    </div>
                    <div className="countdown-timer" role="timer" aria-live="off">
                      <div><b>{countdown.days}</b><span>{tr.countdownDays}</span></div>
                      <div><b>{String(countdown.hours).padStart(2, "0")}</b><span>{tr.countdownHours}</span></div>
                      <div><b>{String(countdown.minutes).padStart(2, "0")}</b><span>{tr.countdownMinutes}</span></div>
                      <div><b>{String(countdown.seconds).padStart(2, "0")}</b><span>{tr.countdownSeconds}</span></div>
                    </div>
                  </div>
                )}
              </section>
            )}
            <div className="search-bar"><Search size={19} aria-hidden="true" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={tr.search} autoComplete="off" aria-label={tr.search} />{query ? <button className="clear-search" onClick={() => setQuery("")} aria-label={tr.close}><X size={17} /></button> : null}</div>
            {birthdaysQuery.isLoading ? <div className="empty-state loading-state"><span className="spinner" /> {tr.loading}</div> : birthdaysQuery.isError ? <div className="empty-state"><strong>{tr.loadError}</strong><span>{tr.loadErrorHint}</span><Button className="button" variant="outline" onClick={() => birthdaysQuery.refetch()}>{tr.retry}</Button></div> : rows.length === 0 ? <div className="empty-state"><div className="empty-cake">🎂</div><strong>{items.length ? tr.noResults(query) : tr.emptyTitle}</strong><span>{items.length ? tr.noResultsHint : tr.emptyHint}</span></div> : <ul className="birthday-list">{rows.map(({ item, info }) => { const soon = info.days <= 7; const urgent = info.days <= 1; return <li key={item.id} className={`birthday-card ${soon ? "soon" : ""} ${urgent ? "urgent" : ""}`}><button className="birthday-main" onClick={() => setModal({ mode: "edit", birthday: item })} aria-label={tr.editAria(item.name)}><span className="date-tile"><span className="date-month">{tr.monthsShort[info.month - 1]}</span><span className="date-day">{info.day}</span></span><span className="birthday-info"><span className="birthday-name">{item.name}</span><span className="birthday-date">{displayDate(info, tr)}</span><span className={`when-pill ${soon ? "soon" : ""} ${urgent ? "urgent" : ""}`}>{info.days === 0 ? <Clock3 size={13} /> : null}{whenText(info, language, tr)}</span></span></button><div className="card-actions"><button onClick={() => setModal({ mode: "edit", birthday: item })} aria-label={tr.editButton(item.name)} title={tr.editEntry}><Pencil size={17} /></button><button className="delete-action" onClick={() => deleteBirthday(item)} aria-label={tr.deleteButton(item.name)} title={tr.deleteButton(item.name)}><Trash2 size={17} /></button></div></li>; })}</ul>}
          </>
        ) : view === "calendar" ? (
          <section className="calendar-panel" aria-label={tr.calendarTab}>
            <div className="calendar-toolbar"><button className="month-nav" onClick={() => changeMonth(-1)} aria-label={tr.previousMonth}><ChevronLeft size={19} /></button><strong>{monthTitle(calendarMonth, language)}</strong><button className="month-nav" onClick={() => changeMonth(1)} aria-label={tr.nextMonth}><ChevronRight size={19} /></button></div>
            <button className="today-button" onClick={() => { setCalendarMonth({ year: today.year, month: today.month }); setSelectedDay(dayKey(today.year, today.month, today.day)); }}>{tr.todayButton}</button>
            <p className="calendar-hint">{tr.calendarHint}</p>
            <div className="calendar-grid">{weekdays.map(day => <span className="calendar-weekday" key={day}>{day}</span>)}{calendarDays.map((day, index) => { if (!day) return <span className="calendar-day empty" key={`empty-${index}`} />; const key = dayKey(calendarMonth.year, calendarMonth.month, day); const hasBirthday = items.some(item => item.birthDate.slice(5) === key.slice(5)); const isToday = key === dayKey(today.year, today.month, today.day); return <button key={key} className={`calendar-day ${hasBirthday ? "has-birthday" : ""} ${selectedDay === key ? "selected" : ""} ${isToday ? "today" : ""}`} onClick={() => setSelectedDay(key)}><span>{day}</span>{hasBirthday ? <i /> : null}</button>; })}</div>
            <div className="selected-day-panel"><h2>{selectedDay ? new Intl.DateTimeFormat(localeFor(language), { day: "numeric", month: "long" }).format(new Date(`${selectedDay}T12:00:00Z`)) : tr.selectDay}</h2><p className="selected-day-label">{tr.birthdaysOnDay}</p>{selectedBirthdays.length ? <ul>{selectedBirthdays.map(item => <li key={item.id}><span className="selected-dot" />{item.name}</li>)}</ul> : <p className="no-birthdays">{tr.noBirthdaysOnDay}</p>}</div>
          </section>
        ) : view === "chat" ? (
          <ChatTab language={language} />
        ) : view === "photos" ? (
          <PhotoTab language={language} tr={tr} />
        ) : view === "notes" ? (
          <NotesTab language={language} tr={tr} />
        ) : (
          <RecipesTab language={language} tr={tr} />
        )}

        <div className="sync-note"><span className="live-dot" /> {tr.liveList}</div>
      </div>

      {view !== "chat" && view !== "photos" && view !== "notes" && view !== "recipes" && <button className="fab" onClick={() => setModal({ mode: "create" })} aria-label={tr.add}><Plus size={31} strokeWidth={2.3} /></button>}

      {modal && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeModal(); }}><section className="bottom-sheet" role="dialog" aria-modal="true" aria-labelledby="birthday-dialog-title"><div className="sheet-handle" /><div className="sheet-title-row"><div><span className="eyebrow">{modal.mode === "edit" ? tr.editEntry : tr.newEntry}</span><h2 id="birthday-dialog-title">{modal.mode === "edit" ? tr.birthday : tr.addRelative}</h2></div><button className="close-inline" onClick={closeModal} aria-label={tr.close}><X size={20} /></button></div><label htmlFor="birthday-name">{tr.name}</label><input id="birthday-name" className="form-input" value={name} onChange={event => setName(event.target.value)} maxLength={60} placeholder={tr.namePlaceholder} autoFocus /><label htmlFor="birthday-date">{tr.date}</label><input id="birthday-date" className="form-input" value={dateInput} onChange={event => setDateInput(formatDateInput(event.target.value))} onBlur={() => setDateInput(normalizeDateInput(dateInput))} inputMode="numeric" autoComplete="off" maxLength={10} placeholder={tr.datePlaceholder} /><p className="hint">{tr.dateHint}</p><div className="form-error" role="alert">{error}</div><div className="sheet-actions"><Button className="button" variant="outline" onClick={closeModal}>{tr.cancel}</Button><Button className="button" onClick={saveBirthday} disabled={createMutation.isPending || updateMutation.isPending}>{modal.mode === "edit" ? tr.save : tr.add}</Button></div></section></div>}
    </main>
  );
}
