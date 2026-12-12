import React from 'react';
import {
  ArrowDown, ArrowRight, AudioLines, BarChart3, CalendarDays, Check, ChevronRight,
  Clock3, FileSpreadsheet, Mic2, ShieldCheck, Sparkles, Users2,
} from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import BrandLogo from './BrandLogo';

interface LandingPageProps {
  onSignIn: () => void;
  onGetStarted: () => void;
}

const features = [
  { icon: Mic2, color: 'bg-violet-100 text-violet-700', title: 'Speak your work into shape', text: 'Record a natural update and let the voice-first work log turn it into clear, editable tasks, outcomes, and time blocks.' },
  { icon: Clock3, color: 'bg-amber-100 text-amber-700', title: 'A day that adds up', text: 'Capture time, breaks, categories, and status in one place. Save a draft as you go, then submit when it is ready.' },
  { icon: AudioLines, color: 'bg-sky-100 text-sky-700', title: 'Keep everyone in sync', text: 'Record morning and evening updates by voice or text, with a simple day-by-day view of progress and blockers.' },
  { icon: BarChart3, color: 'bg-emerald-100 text-emerald-700', title: 'See the whole team', text: 'Admins can move from team-wide trends to an employee’s daily logs, sync-ups, and audit history.' },
  { icon: Sparkles, color: 'bg-rose-100 text-rose-700', title: 'Turn updates into direction', text: 'AI-assisted day and week reports surface themes, risks, highlights, and useful follow-ups for your team.' },
  { icon: FileSpreadsheet, color: 'bg-indigo-100 text-indigo-700', title: 'Reports ready to share', text: 'Export polished spreadsheets and CSV reports, or keep employee workbooks in sync with Google Sheets.' },
];

const LandingPage: React.FC<LandingPageProps> = ({ onSignIn, onGetStarted }) => (
  <LandingPageContent onSignIn={onSignIn} onGetStarted={onGetStarted} />
);

const LandingPageContent: React.FC<LandingPageProps> = ({ onSignIn, onGetStarted }) => {
  const reduceMotion = useReducedMotion();
  const reveal = reduceMotion
    ? { initial: false as const, whileInView: undefined, transition: undefined }
    : { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, transition: { duration: 0.65, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] } };

  return (
  <main className="taskflow-landing min-h-screen overflow-hidden bg-[#faf9f6] text-[#20231f]">
    <motion.header initial={reduceMotion ? false : { opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55 }} className="relative z-10 mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8 lg:px-12">
      <a href="#top" aria-label="Taskflow AI home">
        <BrandLogo size="regular" />
      </a>
      <nav className="hidden items-center gap-8 text-sm font-medium text-[#667067] md:flex">
        <a className="transition hover:text-[#263d32]" href="#features">Features</a>
        <a className="transition hover:text-[#263d32]" href="#how-it-works">How it works</a>
        <a className="transition hover:text-[#263d32]" href="#for-teams">For teams</a>
      </nav>
      <div className="flex items-center gap-2 sm:gap-3">
        <button onClick={onSignIn} className="rounded-full px-3 py-2 text-sm font-semibold text-[#36463a] transition hover:bg-white sm:px-4">Sign in</button>
        <button onClick={onGetStarted} className="rounded-full bg-[#263d32] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-emerald-950/10 transition hover:-translate-y-0.5 hover:bg-[#345242] sm:px-5">Get started <ArrowRight className="ml-1 inline h-4 w-4" /></button>
      </div>
    </motion.header>

    <section id="top" className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-20 pt-12 sm:px-8 sm:pt-16 lg:grid-cols-[1.04fr_.96fr] lg:px-12 lg:pb-28 lg:pt-20">
      <div className="absolute -left-48 top-0 h-96 w-96 rounded-full bg-[#dce7d6]/60 blur-3xl" />
      <motion.div initial={reduceMotion ? false : { opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.75, delay: 0.12 }} className="relative z-10 max-w-2xl">
        <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-[#dfe6db] bg-white/80 px-3.5 py-2 text-xs font-semibold tracking-wide text-[#526b51] shadow-sm"><span className="h-2 w-2 rounded-full bg-[#86a56e]" /> YOUR WORKDAY, IN FOCUS</div>
        <h1 className="font-display text-[3.25rem] font-semibold leading-[1.04] tracking-[-.055em] text-[#202a23] sm:text-6xl lg:text-[4.45rem]">The workday,<br /><span className="text-[#758a63]">beautifully</span> in sync.</h1>
        <p className="mt-7 max-w-xl text-base leading-7 text-[#667067] sm:text-lg sm:leading-8">Taskflow AI brings work logs, daily updates, and team insights together—so the details are clear and the bigger picture comes naturally.</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button onClick={onGetStarted} className="group inline-flex items-center justify-center rounded-full bg-[#263d32] px-6 py-3.5 text-sm font-semibold text-white shadow-xl shadow-emerald-950/15 transition hover:-translate-y-0.5 hover:bg-[#345242]">Get started <ArrowRight className="ml-2 h-4 w-4 transition group-hover:translate-x-1" /></button>
          <a href="#features" className="inline-flex items-center justify-center rounded-full border border-[#d8ded5] bg-white/70 px-6 py-3.5 text-sm font-semibold text-[#3f5143] transition hover:bg-white">Explore the features <ArrowDown className="ml-2 h-4 w-4" /></a>
        </div>
        <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-[#738076]"><span className="inline-flex items-center gap-1.5"><Check className="h-4 w-4 text-[#758a63]" /> Voice-first capture</span><span className="inline-flex items-center gap-1.5"><Check className="h-4 w-4 text-[#758a63]" /> Employee and admin views</span><span className="inline-flex items-center gap-1.5"><Check className="h-4 w-4 text-[#758a63]" /> Shareable reports</span></div>
      </motion.div>

      <motion.div initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 22 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.9, delay: 0.25 }} className="relative mx-auto w-full max-w-[570px] lg:ml-auto">
        <div className="absolute -right-8 -top-10 h-40 w-40 rounded-full bg-[#e8d9b9]/50 blur-2xl" />
        <div className="absolute -bottom-10 -left-10 h-48 w-48 rounded-full bg-[#dce7d6]/70 blur-3xl" />
        <motion.div animate={reduceMotion ? undefined : { y: [0, -7, 0] }} transition={reduceMotion ? undefined : { duration: 6, repeat: Infinity, ease: 'easeInOut' }} className="relative rounded-[2rem] border border-white/90 bg-[#eef0e8] p-3 shadow-[0_30px_90px_-35px_rgba(45,65,47,.3)] sm:p-5">
          <div className="overflow-hidden rounded-[1.45rem] border border-[#e6e9e1] bg-white">
            <div className="flex items-center justify-between border-b border-[#edf0e9] px-5 py-4 sm:px-7"><div className="flex items-center gap-2.5"><BrandLogo size="compact" /><span className="text-sm font-normal text-[#899188]">/ My day</span></div><div className="flex items-center gap-2"><span className="hidden rounded-full bg-[#eef4e9] px-3 py-1.5 text-[10px] font-semibold text-[#668154] sm:inline-flex">● Today</span><span className="grid h-8 w-8 place-items-center rounded-full bg-[#f3e8dc] text-[11px] font-bold text-[#986b4b]">JM</span></div></div>
            <div className="p-5 sm:p-7">
              <div className="flex items-end justify-between"><div><p className="text-xs font-medium text-[#859087]">MONDAY, MAY 19</p><h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">Good morning, Jamie</h2></div><span className="hidden text-xs text-[#7d887d] sm:block">Your day at a glance</span></div>
              <div className="mt-6 grid grid-cols-3 gap-2.5 sm:gap-3"><div className="rounded-2xl bg-[#f5f6f1] p-3 sm:p-4"><p className="text-[10px] font-medium text-[#879087] sm:text-xs">Logged today</p><p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">5.5 <span className="text-xs font-medium text-[#899188]">hrs</span></p></div><div className="rounded-2xl bg-[#f5f6f1] p-3 sm:p-4"><p className="text-[10px] font-medium text-[#879087] sm:text-xs">Work logs</p><p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">4 <span className="text-xs font-medium text-[#899188]">entries</span></p></div><div className="rounded-2xl bg-[#f5f6f1] p-3 sm:p-4"><p className="text-[10px] font-medium text-[#879087] sm:text-xs">Sync-ups</p><p className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">1<span className="text-xs font-medium text-[#899188]">/2</span></p></div></div>
              <div className="mt-5 rounded-2xl border border-[#e9eee5] p-4 sm:p-5"><div className="flex items-center justify-between"><div><div className="flex items-center gap-2 text-sm font-semibold"><span className="grid h-7 w-7 place-items-center rounded-lg bg-[#edf3e9] text-[#70865c]"><Mic2 className="h-3.5 w-3.5" /></span>Quick voice log</div><p className="mt-2 text-xs leading-5 text-[#899188]">Say what you worked on. We’ll organize the details.</p></div><button className="grid h-10 w-10 place-items-center rounded-full bg-[#263d32] text-white shadow-md shadow-emerald-950/15"><Mic2 className="h-4 w-4" /></button></div><div className="mt-4 flex h-7 items-center justify-center gap-1"><span className="h-2 w-1 rounded-full bg-[#b9c9aa]"/><span className="h-4 w-1 rounded-full bg-[#91aa7b]"/><span className="h-6 w-1 rounded-full bg-[#758a63]"/><span className="h-3 w-1 rounded-full bg-[#9db18a]"/><span className="h-5 w-1 rounded-full bg-[#829a6f]"/><span className="h-2 w-1 rounded-full bg-[#bdcdb0]"/><span className="h-4 w-1 rounded-full bg-[#91aa7b]"/><span className="h-6 w-1 rounded-full bg-[#758a63]"/><span className="h-3 w-1 rounded-full bg-[#9db18a]"/><span className="h-5 w-1 rounded-full bg-[#829a6f]"/><span className="h-2 w-1 rounded-full bg-[#bdcdb0]"/></div></div>
              <div className="mt-4 flex items-center gap-3 rounded-2xl bg-[#f8f7f3] p-3.5"><div className="grid h-9 w-9 place-items-center rounded-xl bg-white text-[#778b66] shadow-sm"><Check className="h-4 w-4" /></div><div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><p className="truncate text-xs font-semibold">Reviewed onboarding flow</p><span className="shrink-0 text-[10px] font-medium text-[#879087]">10:00 – 12:30</span></div><p className="mt-1 text-[10px] text-[#90988f]">Product design · Completed</p></div></div>
              <div className="mt-4 flex items-center justify-between border-t border-[#edf0e9] pt-4"><span className="text-xs font-semibold text-[#536256]">Weekly rhythm</span><div className="flex items-end gap-1.5"><span className="h-4 w-3 rounded-t bg-[#d8e2ce]"/><span className="h-6 w-3 rounded-t bg-[#b8c9a9]"/><span className="h-5 w-3 rounded-t bg-[#cbd8bf]"/><span className="h-8 w-3 rounded-t bg-[#758a63]"/><span className="h-6 w-3 rounded-t bg-[#d8e2ce]"/><span className="h-7 w-3 rounded-t bg-[#b8c9a9]"/><span className="h-4 w-3 rounded-t bg-[#e6ebe1]"/></div><span className="text-[10px] text-[#879087]">On track</span></div>
            </div>
          </div>
          <div className="absolute -left-5 top-1/2 hidden -translate-y-1/2 items-center gap-2 rounded-2xl border border-white bg-white px-4 py-3 shadow-xl shadow-emerald-950/10 sm:flex"><span className="grid h-8 w-8 place-items-center rounded-xl bg-[#edf3e9] text-[#758a63]"><Sparkles className="h-4 w-4" /></span><div><p className="text-[10px] font-medium text-[#899188]">A little more clarity</p><p className="text-xs font-semibold">Your week is taking shape</p></div></div>
        </motion.div>
      </motion.div>
    </section>

    <motion.section {...reveal} viewport={{ once: true, amount: 0.5 }} className="border-y border-[#e9ebe3] bg-white/70 px-5 py-5 sm:px-8 lg:px-12"><div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs font-medium text-[#788278] sm:justify-between"><span className="inline-flex items-center gap-2"><Mic2 className="h-4 w-4 text-[#758a63]" /> Natural voice capture</span><span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-[#758a63]" /> Review before you save</span><span className="inline-flex items-center gap-2"><Users2 className="h-4 w-4 text-[#758a63]" /> Built for people and teams</span><span className="inline-flex items-center gap-2"><CalendarDays className="h-4 w-4 text-[#758a63]" /> Day-by-day clarity</span></div></motion.section>

    <motion.section {...reveal} viewport={{ once: true, amount: 0.15 }} id="features" className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-24 lg:px-12"><div className="mx-auto max-w-2xl text-center"><span className="text-xs font-bold uppercase tracking-[.2em] text-[#82936f]">One calmer workday</span><h2 className="mt-4 font-display text-3xl font-semibold tracking-[-.04em] sm:text-4xl">Everything your team needs<br className="hidden sm:block" /> to keep good work moving.</h2><p className="mt-4 text-sm leading-6 text-[#7a837a] sm:text-base">Less chasing updates. More time spent doing the work that matters.</p></div><div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{features.map(({ icon: Icon, color, title, text }, index) => <motion.article key={title} initial={reduceMotion ? false : { opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.25 }} transition={{ duration: 0.45, delay: reduceMotion ? 0 : index * 0.07 }} whileHover={reduceMotion ? undefined : { y: -5 }} className="group rounded-[1.5rem] border border-[#e9ebe3] bg-white p-6 transition duration-300 hover:border-[#d4ddce] hover:shadow-[0_18px_45px_-30px_rgba(45,65,47,.3)] sm:p-7"><span className={`grid h-11 w-11 place-items-center rounded-2xl ${color}`}><Icon className="h-5 w-5" /></span><h3 className="mt-5 font-display text-lg font-semibold tracking-tight">{title}</h3><p className="mt-2 text-sm leading-6 text-[#768076]">{text}</p><span className="mt-5 inline-flex items-center text-xs font-semibold text-[#718660] opacity-0 transition group-hover:opacity-100">Explore feature <ChevronRight className="ml-1 h-3.5 w-3.5" /></span></motion.article>)}</div></motion.section>

    <motion.section {...reveal} viewport={{ once: true, amount: 0.2 }} id="how-it-works" className="bg-[#263d32] px-5 py-20 text-white sm:px-8 sm:py-24 lg:px-12"><div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[.9fr_1.1fr] lg:items-center"><div><span className="text-xs font-bold uppercase tracking-[.2em] text-[#bdcdae]">Simple by design</span><h2 className="mt-4 max-w-lg font-display text-3xl font-semibold tracking-[-.04em] sm:text-4xl">From a quick update to a clearer picture.</h2><p className="mt-5 max-w-lg text-sm leading-7 text-[#d0d9ce]">Taskflow makes the everyday rhythm of work easier to capture, understand, and share—without adding another complicated process.</p><button onClick={onGetStarted} className="mt-7 inline-flex items-center rounded-full bg-[#e7eddf] px-5 py-3 text-sm font-semibold text-[#263d32] transition hover:bg-white">Start with Taskflow <ArrowRight className="ml-2 h-4 w-4" /></button></div><div className="grid gap-3 sm:grid-cols-3">{[{ n:'01', title:'Capture', text:'Log work by voice or with a guided form.' },{ n:'02', title:'Connect', text:'Add morning and evening team updates.' },{ n:'03', title:'Understand', text:'Explore reports, trends, and follow-ups.' }].map((item, index) => <motion.div key={item.n} initial={reduceMotion ? false : { opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.4, delay: reduceMotion ? 0 : index * 0.1 }} className="rounded-2xl border border-white/15 bg-white/[.06] p-5"><span className="text-xs font-bold tracking-widest text-[#bdcdae]">{item.n}</span><h3 className="mt-8 font-display text-xl font-semibold">{item.title}</h3><p className="mt-2 text-sm leading-6 text-[#d0d9ce]">{item.text}</p></motion.div>)}</div></div></motion.section>

    <motion.section {...reveal} viewport={{ once: true, amount: 0.3 }} id="for-teams" className="mx-auto flex max-w-7xl flex-col gap-8 px-5 py-16 sm:px-8 md:flex-row md:items-center md:justify-between lg:px-12"><div className="flex max-w-2xl gap-4"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#e8eee2] text-[#718660]"><Users2 className="h-5 w-5" /></span><div><h2 className="font-display text-xl font-semibold tracking-tight">A better view for every role.</h2><p className="mt-2 text-sm leading-6 text-[#778077]">Employees get a simple space for their day. Admins get the context to support the whole team—from category and holiday management to AI summaries and exports.</p></div></div><button onClick={onGetStarted} className="inline-flex shrink-0 items-center justify-center rounded-full border border-[#d8ded5] bg-white px-5 py-3 text-sm font-semibold text-[#36463a] transition hover:border-[#aab99f] hover:bg-[#f7f8f4]">Meet Taskflow AI <ArrowRight className="ml-2 h-4 w-4" /></button></motion.section>

    <footer className="border-t border-[#e9ebe3] px-5 py-7 sm:px-8 lg:px-12"><div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 text-xs text-[#899188] sm:flex-row"><a href="#top" aria-label="Taskflow AI home"><BrandLogo size="compact" /></a><span>Make every update count.</span><span>© {new Date().getFullYear()} Taskflow AI</span></div></footer>
  </main>
  );
};

export default LandingPage;
