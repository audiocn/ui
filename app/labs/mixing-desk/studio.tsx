"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useLayoutEffect,
  useState,
} from "react";

import { useMixSet } from "@/components/blocks/mix-set/use-mix-set";
import type { MixSet } from "@/components/blocks/mix-set/use-mix-set";
import { useMixer } from "@/hooks/use-mixer";
import { SILENCE_DB } from "@/lib/audio/decibels";
import {
  barBeatAt,
  formatBarBeat,
  formatClock,
  mixerChannelsFor,
} from "@/lib/mix-set/controls";
import { KANAL_FABLE as song } from "@/lib/mix-set/kanal-fable";

import { bindings, displayedBeat, headroom, shortcut } from "./controls";
import type { Range, Switch, Bindings } from "./controls";
import type { mount } from "./scene";

import styles from "./studio.module.css";

const Slider = ({ range }: { range: Range }) => (
  <label>
    {range.label}
    <input
      aria-label={range.label}
      aria-valuetext={range.text}
      type="range"
      min={range.min}
      max={range.max}
      step={range.step}
      value={Math.max(range.min, range.value)}
      onDoubleClick={() => range.set(range.reset)}
      onChange={(event) => {
        const v = event.target.valueAsNumber;
        range.set(v === -60 ? SILENCE_DB : v);
      }}
    />
    {range.text}
  </label>
);
const Key = ({ control }: { control: Switch }) => (
  <button
    type="button"
    aria-pressed={control.on}
    onClick={() => control.press()}
  >
    {control.label}
  </button>
);

const Controls = ({ desk, position }: { desk: Bindings; position: number }) => (
  <details className={styles.controls}>
    <summary>Controls</summary>
    <section aria-label="Keyboard controls">
      <p>
        Space plays or pauses. Home stops. [ and ] step a bar. Drag knobs
        vertically. Hold Alt for fine adjustments. Double-click or double-tap to
        reset. Escape leaves full screen and keeps your mix. Exit ends the
        session.
      </p>
      <Slider
        range={{
          ...desk.position,
          text: formatClock(position),
          value: position,
        }}
      />
      <Slider range={desk.master} />
      <Slider range={desk.intensity} />
      <Key control={desk.mute} />
      {desk.strips.map((strip) => (
        <fieldset key={strip.id}>
          <legend>{strip.title}</legend>
          <Slider range={strip.gain} />
          <Slider range={strip.pan} />
          <Key control={strip.mute} />
          <Key control={strip.solo} />
        </fieldset>
      ))}
    </section>
  </details>
);

const Display = ({ mix, desk }: { mix: MixSet; desk: Bindings }) => {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    let last = -1;
    return mix.position.subscribe(({ seconds }) => {
      const next = displayedBeat(seconds);
      if (next !== last) {
        setBeat(next);
        last = next;
      }
    });
  }, [mix.position]);
  return (
    <>
      <div className={styles.readout}>
        <div>
          <small>Walzer / {song.bpm} BPM</small>
          {song.title}
        </div>
        <div>
          <small>
            {mix.layout ? `${mix.strips.length} ${mix.layout}` : "Auto layout"}
          </small>
          <b data-state={mix.status}>{mix.status}</b>
        </div>
        <div>
          <small>Bar · beat</small>
          <span data-testid="bar">{formatBarBeat(barBeatAt(beat, song))}</span>
        </div>
        <div>
          <small>Position</small>
          {formatClock(beat)} / {formatClock(song.seconds)}
        </div>
      </div>
      {mix.layout ? <Controls desk={desk} position={beat} /> : null}
    </>
  );
};
const sessionChannels = mixerChannelsFor(song);
const changeFullscreen = async (enter: boolean) => {
  try {
    await (enter
      ? document.documentElement.requestFullscreen?.()
      : document.exitFullscreen());
  } catch {
    // Embedded browsers can keep the desk in the current viewport.
  }
};
const loadScene = async () => {
  try {
    return await import("./scene");
  } catch {
    return null;
  }
};
const Session = ({ reset }: { reset: () => void }) => {
  const mixer = useMixer({
    channels: sessionChannels,
    master: { gainDb: headroom },
  });
  const mix = useMixSet({ mixerState: mixer.state, song });
  const desk = bindings(mix, mixer);
  const latest = useRef({ desk, mix });
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof mount> | null>(null);
  const [active, setActive] = useState(false);
  const moduleRef = useRef<ReturnType<typeof loadScene> | null>(null);
  const output = useRef<HTMLOutputElement>(null);
  const header = useRef<HTMLElement>(null);
  const [graphics, setGraphics] = useState<"loading" | "ready" | "lost">(
    "loading"
  );
  const exit = useCallback(() => {
    if (document.fullscreenElement) {
      changeFullscreen(false);
    }
    reset();
  }, [reset]);
  const hotkey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape") {
      const drawer = header.current?.querySelector("details");
      if (drawer?.open) {
        drawer.open = false;
        drawer.querySelector("summary")?.focus();
      } else if (document.fullscreenElement) {
        changeFullscreen(false);
      }
      return;
    }
    if (event.defaultPrevented || !(event.target instanceof HTMLElement)) {
      return;
    }
    const action = shortcut(event, event.target);
    if (!action) {
      return;
    }
    event.preventDefault();
    if (action === "toggle") {
      mix.toggle();
    } else if (action === "stop") {
      mix.stop();
    } else {
      mix.stepBeats((action === "next-bar" ? 1 : -1) * song.beatsPerBar);
    }
  });
  useEffect(() => {
    if (!active) {
      return;
    }
    const keys = (event: KeyboardEvent) => hotkey(event);
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, [active]);
  useLayoutEffect(() => {
    latest.current = { desk, mix };
    scene.current?.sync();
  }, [desk, mix]);
  const ready =
    active && Boolean(mix.layout) && !mix.error && graphics !== "lost";
  useEffect(() => {
    const node = canvas.current;
    const readout = output.current;
    if (!(ready && node)) {
      return;
    }
    let live = true;
    let pending = 0;
    node.focus();
    const error = () => {
      if (live) {
        setGraphics("lost");
      }
    };
    const init = async () => {
      try {
        const graphicsModule = await moduleRef.current;
        if (!graphicsModule) {
          error();
          return;
        }
        if (live) {
          // Let module evaluation finish before acquiring the WebGL context.
          pending = requestAnimationFrame(() => {
            try {
              scene.current = graphicsModule.mount(
                node,
                latest.current.mix,
                () => latest.current.desk,
                (text) => {
                  if (readout) {
                    readout.textContent = text;
                  }
                },
                error,
                () => setGraphics("ready")
              );
            } catch {
              error();
            }
          });
        }
      } catch {
        error();
      }
    };
    init();
    return () => {
      live = false;
      if (readout) {
        readout.textContent = "";
      }
      cancelAnimationFrame(pending);
      scene.current?.dispose();
      scene.current = null;
    };
  }, [ready]);
  const enter = () => {
    moduleRef.current = loadScene();
    mix.play();
    changeFullscreen(true);
    setActive(true);
  };
  if (!active) {
    return (
      <div className={styles.landing}>
        <div className={styles.mark} aria-hidden="true">
          {Array.from({ length: 43 }, (_, i) => (
            <i
              key={`bar-${i}`}
              style={
                {
                  "--height": `${13 + Math.abs(Math.sin(i * 0.65) * Math.sin(i * 0.17)) * 82}%`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
        <p>audiocn &nbsp; / &nbsp; Labs · Experimental 3D mixing desk</p>
        <h1>{song.title}</h1>
        <button type="button" onClick={enter}>
          Enter <span>↗</span>
        </button>
        <small>Starts audio in full screen</small>
      </div>
    );
  }
  return (
    <>
      <header
        ref={header}
        className={styles.header}
        onFocus={(event) =>
          scene.current?.focus(
            event.target.getAttribute("aria-label") ?? event.target.textContent
          )
        }
        onBlur={() => scene.current?.focus(null)}
      >
        <Display desk={desk} mix={mix} />
        <button type="button" onClick={exit}>
          Exit ↗
        </button>
      </header>
      <div className={styles.stage}>
        {ready ? (
          <canvas
            aria-busy={graphics === "loading"}
            onKeyDown={(event) => {
              if (event.key === "Tab" && !event.shiftKey) {
                event.preventDefault();
                header.current?.querySelector("summary")?.focus();
              }
            }}
            tabIndex={-1}
            aria-label="3D mixing desk. Open Controls for keyboard access."
            ref={canvas}
          />
        ) : null}
        {graphics === "lost" ? (
          <div className={styles.landing}>
            <p role="alert">Graphics interrupted</p>
            <button
              type="button"
              onClick={() => {
                moduleRef.current = loadScene();
                setGraphics("loading");
              }}
            >
              Retry graphics
            </button>
          </div>
        ) : null}
        {graphics === "loading" || mix.error ? (
          <p className={styles.loading} aria-live="polite">
            {mix.error ?? (ready ? "Lighting the desk…" : "Loading Kanal…")}
          </p>
        ) : null}
        {/* The pan/zoom hint and zoom buttons have nothing to act on without a desk. */}
        {graphics === "lost" ? null : (
          <>
            <div className={styles.tools}>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => scene.current?.zoom(-1)}
              >
                −
              </button>
              <button type="button" onClick={() => scene.current?.zoom(0)}>
                Fit
              </button>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => scene.current?.zoom(1)}
              >
                +
              </button>
            </div>
            <output ref={output} />
          </>
        )}
      </div>
    </>
  );
};
const docs = "/docs/blocks/mix-set";
export const Studio = () => {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [session, setSession] = useState(0);
  const reset = useCallback(() => setSession((id) => id + 1), []);
  const router = useRouter();
  const openDocs = async () => {
    await changeFullscreen(false);
    router.push(docs);
  };
  useEffect(() => {
    const ctx = document.createElement("canvas").getContext("webgl2");
    const id = requestAnimationFrame(() => setAvailable(Boolean(ctx)));
    ctx?.getExtension("WEBGL_lose_context")?.loseContext();
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <main className={styles.studio}>
      {available === false ? (
        <div className={styles.landing}>
          <p>This desk needs WebGL 2.</p>
          <Link href={docs}>Open the 2D mix set</Link>
        </div>
      ) : null}
      {available ? <Session key={session} reset={reset} /> : null}
      <div className={styles.credit}>
        <span>
          Walzer by {song.credit.author} ·{" "}
          <a
            target="_blank"
            rel="noopener noreferrer"
            href="/walzer/LICENSE.txt"
          >
            MIT licence
          </a>{" "}
          ·{" "}
          <a
            target="_blank"
            rel="noopener noreferrer"
            href="/walzer/THIRD_PARTY_NOTICES.txt"
          >
            Notices
          </a>{" "}
          ·{" "}
          <a
            target="_blank"
            rel="noopener noreferrer"
            href="/walzer/audio/SOURCES.txt"
          >
            Samples
          </a>
        </span>
        <Link
          href={docs}
          prefetch={false}
          onNavigate={(event) => {
            if (document.fullscreenElement) {
              event.preventDefault();
              openDocs();
            }
          }}
        >
          2D mix set ↗
        </Link>
      </div>
    </main>
  );
};
