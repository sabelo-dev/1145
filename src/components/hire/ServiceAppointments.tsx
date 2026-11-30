import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import {
  bookServiceSlot, cancelServiceSlot, fetchAvailableServiceSlots, fetchServiceInbox,
  fetchServiceSchedule, publishServiceSlot, readServiceInquiry, sendServiceInquiry,
} from "@/services/serviceMarketplace";
import type { ServiceListing } from "@/types/services";

const section = "rounded-2xl border border-border bg-card p-4 sm:p-5";
const zone = "Africa/Johannesburg";
const date = new Intl.DateTimeFormat("en-ZA", { timeZone: zone, dateStyle: "medium", timeStyle: "short" });
const calendarDay = () => {
  const parts = new Intl.DateTimeFormat("en-ZA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date());
  return ["year", "month", "day"].map((field) => parts.find((part) => part.type === field)?.value).join("-");
};

const slotLabel = (start: string, end: string) => `${date.format(new Date(start))} – ${date.format(new Date(end))}`;
const localTimestamp = (value: string) => `${value}:00+02:00`;
const reportError = (error: Error) => toast.error(error.message);

function useAppointmentRefresh() {
  const queryClient = useQueryClient();
  return () => Promise.all(["service-availability", "service-schedule", "service-inbox"].map(
    (key) => queryClient.invalidateQueries({ queryKey: [key] }),
  ));
}

export function ListingAppointments({ listing, ownListing }: { listing: ServiceListing; ownListing: boolean }) {
  const { user } = useAuth();
  const [selectedDay, setSelectedDay] = useState("");
  const [selectedSlot, setSelectedSlot] = useState("");
  const [question, setQuestion] = useState("");
  const [showQuestion, setShowQuestion] = useState(false);
  const [sentThread, setSentThread] = useState<string | null>(null);
  const refresh = useAppointmentRefresh();
  const { data: slots, isLoading, isError } = useQuery({
    queryKey: ["service-availability", listing.id, selectedDay],
    queryFn: () => fetchAvailableServiceSlots(listing.id, selectedDay || null),
    refetchInterval: 30_000,
    enabled: !ownListing,
  });
  const booking = useMutation({
    mutationFn: bookServiceSlot,
    onSuccess: () => { setSelectedSlot(""); toast.success("Appointment booked"); void refresh(); },
    onError: (error: Error) => { reportError(error); void refresh(); },
  });
  const inquiry = useMutation({
    mutationFn: () => sendServiceInquiry(listing.id, null, question),
    onSuccess: (thread) => { setQuestion(""); setShowQuestion(false); setSentThread(thread); void refresh(); },
    onError: reportError,
  });
  const login = <Button variant="outline" asChild><Link to="/login" state={{ from: `/hire/${listing.slug}` }}>Sign in to book or message</Link></Button>;
  if (ownListing) return null;
  const currentSlot = slots?.find((slot) => slot.id === selectedSlot);

  return (
    <div className="mt-5 space-y-4">
      <section className={section} aria-labelledby="service-availability-title">
        <h2 id="service-availability-title" className="flex items-center gap-2 font-semibold"><CalendarDays className="h-5 w-5" aria-hidden /> Book an appointment</h2>
        <p className="mt-2 text-sm text-text-secondary">Reserve a time in advance. Times are in South African Standard Time. Booking doesn’t charge you.</p>
        <form className="mt-4 space-y-3" onSubmit={(event) => { event.preventDefault(); if (user && currentSlot) booking.mutate(currentSlot.id); }}>
          <div>
            <Label htmlFor="appointment-day">Filter by date</Label>
            <div className="mt-1 flex gap-2">
              <Input id="appointment-day" className="min-w-0" type="date" min={calendarDay()} value={selectedDay}
                onChange={(event) => { setSelectedDay(event.target.value); setSelectedSlot(""); }} />
              {selectedDay && <Button variant="ghost" type="button" onClick={() => { setSelectedDay(""); setSelectedSlot(""); }}>Clear</Button>}
            </div>
          </div>
          {isLoading && <p role="status" className="text-sm">Checking availability…</p>}
          {isError && <p role="alert" className="text-sm text-destructive">Availability could not be loaded.</p>}
          {slots?.length === 0 && <p className="text-sm text-text-secondary">{selectedDay ? "No openings on this date." : "No openings have been posted yet."}</p>}
          {!!slots?.length && <>
            <Label htmlFor="appointment-time">Available times</Label>
            <select id="appointment-time" className="block w-full rounded-md border bg-background px-3 py-2 text-sm" value={currentSlot?.id ?? ""}
              onChange={(event) => setSelectedSlot(event.target.value)}>
              <option value="">Choose a time</option>
              {slots.map((slot) => <option key={slot.id} value={slot.id}>{slotLabel(slot.starts_at, slot.ends_at)}</option>)}
            </select>
            {user ? <Button variant="cta" type="submit" disabled={!currentSlot || booking.isPending}>Confirm appointment</Button> : login}
          </>}
          {booking.isSuccess && <p role="status" className="text-sm">Appointment confirmed. <Link className="underline" to="/hire/orders">View your bookings</Link></p>}
        </form>
      </section>
      <section className={section} aria-labelledby="service-inquiry-title">
        <h2 id="service-inquiry-title" className="flex items-center gap-2 font-semibold"><MessageCircle className="h-5 w-5" aria-hidden /> Ask the provider</h2>
        <p className="mt-2 text-sm text-text-secondary">Ask about the service or arrange the details of your appointment in a private conversation.</p>
        <div className="mt-3">
          {!user ? login : sentThread ? (
            <Link className="font-medium underline" to={`/hire/orders?thread=${sentThread}`}>Open conversation</Link>
          ) : showQuestion ? (
            <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (question.trim()) inquiry.mutate(); }}>
              <Label htmlFor="provider-question">Your question</Label>
              <Textarea id="provider-question" rows={3} maxLength={2000} disabled={inquiry.isPending} value={question} onChange={(event) => setQuestion(event.target.value)} />
              <Button type="submit" disabled={!question.trim() || inquiry.isPending}>Send inquiry</Button>
            </form>
          ) : <Button type="button" variant="outline" onClick={() => setShowQuestion(true)}>Write a message</Button>}
        </div>
      </section>
    </div>
  );
}

export function ServiceCalendar({ listings = [], provider = false, canPublish = false }: {
  listings?: ServiceListing[]; provider?: boolean; canPublish?: boolean;
}) {
  const { user } = useAuth();
  const [listingId, setListingId] = useState("");
  const [start, setStart] = useState("");
  const [duration, setDuration] = useState("60");
  const refresh = useAppointmentRefresh();
  const { data: entries, isLoading, isError } = useQuery({
    queryKey: ["service-schedule", user?.id, provider],
    queryFn: () => fetchServiceSchedule(provider), enabled: !!user, refetchInterval: 30_000,
  });
  const publish = useMutation({
    mutationFn: () => {
      const starts = localTimestamp(start);
      return publishServiceSlot(listingId, starts, new Date(new Date(starts).getTime() + Number(duration) * 60_000).toISOString());
    },
    onSuccess: () => { setStart(""); toast.success("Time published"); void refresh(); },
    onError: reportError,
  });
  const cancel = useMutation({
    mutationFn: ({ slot, booking }: { slot: string; booking: string | null }) => cancelServiceSlot(slot, booking),
    onSuccess: () => { toast.success("Calendar updated"); void refresh(); },
    onError: (error: Error) => { reportError(error); void refresh(); },
  });
  const published = listings.filter((listing) => listing.status === "published");
  const change = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (published.some((listing) => listing.id === listingId) && start) publish.mutate();
  };

  return (
    <section className={section}>
      <h2 className="type-title flex items-center gap-2"><CalendarDays className="h-5 w-5" aria-hidden /> {provider ? "Booking calendar" : "My appointments"}</h2>
      <p className="mt-1 text-sm text-text-secondary">Times are shown in South African Standard Time.</p>
      {provider && canPublish && (
        published.length ? <form onSubmit={change} className="mt-4 grid items-end gap-3 rounded-xl bg-surface-muted p-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0">
            <Label htmlFor="booking-service">Published service</Label>
            <select id="booking-service" required value={listingId} onChange={(event) => setListingId(event.target.value)} className="mt-1 block h-10 w-full rounded-md border bg-background px-3 text-sm">
              <option value="">Choose a service</option>
              {published.map((listing) => <option key={listing.id} value={listing.id}>{listing.title}</option>)}
            </select>
          </div>
          <div className="min-w-0">
            <Label htmlFor="booking-start">Start date and time</Label>
            <Input id="booking-start" type="datetime-local" required value={start} min={`${calendarDay()}T00:00`} onChange={(event) => setStart(event.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="booking-duration">Duration in minutes</Label>
            <Input id="booking-duration" type="number" min={15} max={480} step={1} required value={duration} onChange={(event) => setDuration(event.target.value)} className="mt-1" />
          </div>
          <Button variant="cta" type="submit" disabled={publish.isPending}>Publish time</Button>
        </form> : <p className="mt-4 text-sm text-text-secondary">Publish a service before adding available times.</p>
      )}
      {isLoading && <p role="status" className="mt-4 text-sm">Loading appointments…</p>}
      {isError && <p role="alert" className="mt-4 text-sm text-destructive">Appointments could not be loaded.</p>}
      {entries?.length === 0 && <p className="mt-4 text-sm text-text-secondary">{provider ? "No upcoming slots or appointments." : "You haven’t booked an appointment yet."}</p>}
      {!!entries?.length && (
        <ul className="mt-4 divide-y divide-border">
          {entries.map((entry) => {
            const cancellable = (entry.status === "available" || entry.status === "booked") && new Date(entry.starts_at).getTime() > Date.now();
            return (
              <li key={entry.booking_id ?? entry.slot_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{entry.title}</p>
                  <p className="text-sm text-text-secondary">{slotLabel(entry.starts_at, entry.ends_at)}</p>
                  <p className="text-sm text-text-secondary">{entry.status === "past" ? "Past appointment" : entry.status.charAt(0).toUpperCase() + entry.status.slice(1)}{provider && entry.thread_id && ` · Client ref ${entry.thread_id.slice(0, 8)}`}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {entry.thread_id && <Button asChild variant="outline" size="sm"><Link to={provider ? `/hire/provider?tab=inbox&thread=${entry.thread_id}` : `/hire/orders?thread=${entry.thread_id}`}>Message {provider ? "client" : "provider"}</Link></Button>}
                  {cancellable && <Button type="button" variant="outline" size="sm" disabled={cancel.isPending} onClick={() => {
                    const prompt = entry.booking_id ? "Cancel this appointment?" : "Remove this available time?";
                    if (window.confirm(prompt)) cancel.mutate({ slot: entry.slot_id, booking: entry.booking_id });
                  }}>{entry.booking_id ? "Cancel appointment" : "Remove time"}</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function ServiceInbox({ provider = false }: { provider?: boolean }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const requestedThread = params.get("thread");
  const threadId = requestedThread && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestedThread)
    ? requestedThread.toLowerCase() : null;
  const { data: threads, isLoading, isError } = useQuery({
    queryKey: ["service-inbox", user?.id, provider, threadId],
    queryFn: () => fetchServiceInbox(provider, threadId), enabled: !!user, refetchInterval: 20_000,
  });
  const active = threads?.find((thread) => thread.id === threadId);
  return (
    <section className={section}>
      <h2 className="type-title flex items-center gap-2"><MessageCircle className="h-5 w-5" aria-hidden /> Service inbox</h2>
      {isLoading && <p role="status" className="mt-4 text-sm">Loading conversations…</p>}
      {isError && <p role="alert" className="mt-4 text-sm text-destructive">Conversations could not be loaded.</p>}
      {threads?.length === 0 && <p className="mt-4 text-sm text-text-secondary">No conversations yet.</p>}
      {!!threads?.length && (
        <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <ul className="max-h-80 space-y-2 overflow-auto">
            {threads.map((thread) => (
              <li key={thread.id}>
                <button type="button" aria-pressed={thread.id === active?.id}
                  className={cn("w-full rounded-xl border border-border p-3 text-left", thread.id === active?.id && "bg-surface-selected")}
                  onClick={() => { const next = new URLSearchParams(params); next.set("thread", thread.id); setParams(next); }}>
                  <span className="block break-words font-semibold">{thread.title}</span>
                  <span className="block text-xs text-text-secondary">{provider && `Client ref ${thread.id.slice(0, 8)} · `}{date.format(new Date(thread.updated_at))}</span>
                  {thread.awaiting_provider && <span className="text-xs font-semibold text-brand">{provider ? "Needs a reply" : "Awaiting provider reply"}</span>}
                </button>
              </li>
            ))}
          </ul>
          {active ? <ServiceInquiryThread key={active.id} threadId={active.id} title={active.title} provider={provider} /> :
            <p className="rounded-xl border border-dashed p-4 text-sm text-text-secondary">{threadId ? "That conversation is unavailable. Select a conversation from the list." : "Select a conversation to read and reply."}</p>}
        </div>
      )}
    </section>
  );
}

function ServiceInquiryThread({ threadId, title, provider }: { threadId: string; title: string; provider: boolean }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [body, setBody] = useState("");
  const key = ["service-inquiry-messages", user?.id, threadId];
  const messages = useInfiniteQuery({
    queryKey: key,
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => readServiceInquiry(threadId, pageParam),
    getNextPageParam: (page) => page.length === 50 ? page[page.length - 1].id : undefined,
    refetchInterval: 15_000,
  });
  const send = useMutation({
    mutationFn: () => sendServiceInquiry(null, threadId, body),
    onSuccess: () => {
      setBody("");
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: ["service-inbox"] });
    },
    onError: reportError,
  });
  return (
    <div className="min-w-0 rounded-xl border border-border p-3 sm:p-4">
      <h3 className="break-words font-semibold">{title}</h3>
      {messages.hasNextPage && <Button type="button" variant="ghost" size="sm" disabled={messages.isFetchingNextPage} onClick={() => void messages.fetchNextPage()}>Load earlier messages</Button>}
      {messages.isLoading && <p role="status" className="mt-3 text-sm">Loading messages…</p>}
      {messages.isError && <p role="alert" className="mt-3 text-sm text-destructive">Messages could not be loaded.</p>}
      <ul className="mt-3 space-y-2" aria-live="polite">
        {messages.data?.pages.flat().reverse().map((message) => (
          <li key={message.id} className={cn("rounded-lg p-3", message.from_provider === provider ? "bg-surface-selected" : "bg-surface-muted")}>
            <p className="text-xs text-text-secondary">{message.from_provider === provider ? "You" : message.from_provider ? "Provider" : "Client"} · {date.format(new Date(message.created_at))}</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">{message.body}</p>
          </li>
        ))}
      </ul>
      <form className="mt-4 space-y-2" onSubmit={(event) => { event.preventDefault(); if (body.trim()) send.mutate(); }}>
        <Label htmlFor="service-inquiry-reply">Message</Label>
        <Textarea id="service-inquiry-reply" rows={3} maxLength={2000} disabled={send.isPending} value={body} onChange={(event) => setBody(event.target.value)} />
        <Button type="submit" disabled={!body.trim() || send.isPending}>Send message</Button>
      </form>
    </div>
  );
}
