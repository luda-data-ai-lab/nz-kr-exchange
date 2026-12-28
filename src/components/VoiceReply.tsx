"use client";

import { useEffect, useRef, useState } from "react";
import { exchangeLengths, type ExchangeThread } from "../lib/exchange";
import { voiceMaxBytes, voiceMaxSeconds, voiceMime } from "../lib/voice";
import { ExchangeField, ExchangeForm, exchangeButton } from "./ExchangeControls";
import { authRequest } from "./auth-client";
import { useLocale } from "./LocaleProvider";

type Posted = { thread: ExchangeThread };
type Attachment = { audio: Blob; durationSec: number; url: string };
const captureMimes = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];

export function VoiceReply({ threadId, saved }: { threadId: string; saved: (value: Posted) => void }) {
  const { messages: { exchange: t, voice: v } } = useLocale();
  const [attachment, setAttachment] = useState<Attachment>();
  const [capture, setCapture] = useState<"waiting" | "recording">();
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder>(null);
  const stopCapture = useRef<() => void>(null);
  const mounted = useRef(false);
  const canRecord = !!(typeof MediaRecorder !== "undefined" && navigator.mediaDevices?.getUserMedia);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopCapture.current?.();
    };
  }, []);

  useEffect(() => () => {
    if (attachment) URL.revokeObjectURL(attachment.url);
  }, [attachment]);

  function attach(audio: Blob, durationSec: number) {
    if (!audio.size || audio.size > voiceMaxBytes || !voiceMime(audio.type)) {
      setAttachment(undefined);
      setError(v.invalidFile);
      return;
    }
    setError("");
    setAttachment({ audio, durationSec, url: URL.createObjectURL(audio) });
  }

  async function start() {
    setError("");
    setCapture("waiting");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tracks = stream.getTracks();
      if (!mounted.current) {
        tracks.forEach((track) => track.stop());
        return;
      }
      const mimeType = captureMimes.find((candidate) => MediaRecorder.isTypeSupported(candidate));
      const active = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 64_000 });
      const chunks: Blob[] = [];
      let stored = 0;
      let failed = false;
      const started = performance.now();
      const timer = setTimeout(() => {
        if (active.state === "recording") active.stop();
      }, voiceMaxSeconds * 1000 - 500);
      const cleanup = () => {
        clearTimeout(timer);
        tracks.forEach((track) => track.stop());
        recorder.current = null;
        stopCapture.current = null;
      };
      stopCapture.current = cleanup;
      recorder.current = active;
      active.ondataavailable = ({ data }) => {
        stored += data.size;
        if (stored > voiceMaxBytes) {
          failed = true;
          if (active.state === "recording") active.stop();
        } else if (data.size) chunks.push(data);
      };
      active.onerror = () => {
        failed = true;
        cleanup();
        if (mounted.current) {
          setCapture(undefined);
          setError(v.captureError);
        }
      };
      active.onstop = () => {
        cleanup();
        if (!mounted.current) return;
        setCapture(undefined);
        if (failed) {
          setError(v.captureError);
          return;
        }
        if (input.current) input.current.value = "";
        const duration = Math.max(1, Math.min(voiceMaxSeconds, Math.ceil((performance.now() - started) / 1000)));
        attach(new Blob(chunks, { type: active.mimeType || chunks[0]?.type }), duration);
      };
      active.start(250);
      setCapture("recording");
    } catch {
      stopCapture.current?.();
      stream?.getTracks().forEach((track) => track.stop());
      if (mounted.current) {
        setCapture(undefined);
        setError(v.captureError);
      }
    }
  }

  function request(form: FormData) {
    form.set("threadId", threadId);
    if (!attachment) return authRequest<Posted>("/api/messages", Object.fromEntries(form));
    form.set("audio", attachment.audio, "voice");
    form.set("durationSec", String(attachment.durationSec));
    return authRequest<Posted>("/api/voice", form);
  }

  return <ExchangeForm endpoint="/api/messages" fields={{ threadId }} submit={attachment ? v.send : t.reply}
    request={request} submitDisabled={!!capture} saved={(value) => {
      setAttachment(undefined);
      setError("");
      saved(value);
    }}>
    <ExchangeField name="body" label={attachment ? v.caption : t.replyField} maxLength={exchangeLengths.body}
      multiline required={!attachment} />
    <div className="space-y-2 rounded-lg border border-slate-200 p-3">
      <p className="text-sm">{v.help}</p>
      {canRecord && <button type="button" className={exchangeButton} disabled={capture === "waiting"}
        onClick={() => capture === "recording" ? recorder.current?.stop() : void start()}>
        {capture === "waiting" ? v.waiting : capture === "recording" ? v.stop : v.record}
      </button>}
      <label className="block text-sm font-semibold">{v.file}
        <input ref={input} type="file" disabled={!!capture} className="mt-1 block w-full font-normal"
          accept="audio/webm,video/webm,audio/ogg,audio/wav,audio/x-wav,audio/wave,audio/vnd.wave,audio/mp4,video/mp4,audio/m4a,audio/x-m4a,.webm,.ogg,.wav,.m4a,.mp4"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) attach(file, voiceMaxSeconds);
            else setAttachment(undefined);
          }} />
      </label>
      {attachment && <>
        <audio aria-label={v.preview} className="w-full max-w-sm" controls controlsList="nodownload" src={attachment.url} />
        <button type="button" className={exchangeButton} disabled={!!capture} onClick={() => {
          if (input.current) input.current.value = "";
          setAttachment(undefined);
          setError("");
        }}>{v.remove}</button>
      </>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </div>
  </ExchangeForm>;
}
