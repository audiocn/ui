"use client";

import {
  CircleNotchIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
} from "@phosphor-icons/react";
import { useRef } from "react";
import type { ChangeEvent, KeyboardEvent, PointerEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Knob,
  KnobDial,
  KnobLabel,
  KnobPointer,
  KnobRange,
  KnobTrack,
  KnobValue,
} from "@/components/ui/knob";
import {
  LcdDisplay,
  LcdDisplayLabel,
  LcdDisplayRow,
  LcdDisplayValue,
} from "@/components/ui/lcd-display";
import { useFrameSource } from "@/hooks/use-frame-source";
import {
  barBeatAt,
  beatSeconds,
  formatBarBeat,
  formatClock,
} from "@/lib/mix-set/controls";
import type { MixSetSong } from "@/lib/mix-set/controls";
import { cn } from "@/lib/utils";
import type { EnginePosition } from "@/lib/walzer/engine-host";
import type { StemLayout } from "@/lib/walzer/stems";

import type { MixSet } from "./use-mix-set";

const layoutLabel = (song: MixSetSong, layout: StemLayout | null): string => {
  if (layout === "mix") {
    return "1 mix";
  }
  if (layout === "groups") {
    return `${song.layers.length} layers`;
  }
  return layout ? `${song.tracks.length} stems` : "Stems";
};

const PAGE_KEYS: Record<string, number | undefined> = {
  PageDown: -1,
  PageUp: 1,
};

const STATUS_LABELS: Record<MixSet["status"], string> = {
  error: "Error",
  idle: "Ready",
  loading: "Loading",
  paused: "Paused",
  playing: "Playing",
  ready: "Ready",
};

/** A section marker every eight bars. */
const SECTION_BARS = 8;

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** Bar and beat on the display, written straight to the DOM once per beat. */
const PositionReadout = ({
  song,
  position,
}: {
  song: MixSetSong;
  position: MixSet["position"];
}) => {
  const barRef = useRef<HTMLSpanElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const shown = useRef("");
  useFrameSource(
    position,
    (frame: EnginePosition) => {
      const text = formatBarBeat(barBeatAt(frame.seconds, song));
      if (text === shown.current) {
        return;
      }
      shown.current = text;
      if (barRef.current) {
        barRef.current.textContent = text;
      }
      if (clockRef.current) {
        clockRef.current.textContent = formatClock(frame.seconds);
      }
    },
    { target: barRef }
  );
  return (
    <LcdDisplayRow>
      <LcdDisplayLabel>
        Bar <span ref={barRef}>01.1</span>
      </LcdDisplayLabel>
      <span className="text-(--lcd-display-lit) tabular-nums" ref={clockRef}>
        0:00
      </span>
    </LcdDisplayRow>
  );
};

/**
 * Where the song is: a native range input over a progress fill, so the keyboard and
 * screen readers get a real slider. Arrows step a beat; dragging jumps on release.
 */
const PositionSlider = ({
  song,
  mixSet,
}: {
  song: MixSetSong;
  mixSet: MixSet;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const beat = useRef(-1);
  const dragging = useRef(false);
  const step = beatSeconds(song);
  const sections = Array.from(
    { length: Math.max(1, Math.round(song.bars / SECTION_BARS)) },
    (_, index) => index
  );

  useFrameSource(
    mixSet.position,
    (frame: EnginePosition) => {
      if (dragging.current) {
        return;
      }
      const fraction = Math.min(1, frame.seconds / song.seconds);
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${fraction.toFixed(4)})`;
      }
      const input = inputRef.current;
      const nextBeat = Math.floor(frame.seconds / step);
      if (input && nextBeat !== beat.current) {
        beat.current = nextBeat;
        const { bar, beat: inBar } = barBeatAt(frame.seconds, song);
        input.value = String(nextBeat * step);
        input.setAttribute("aria-valuetext", `Bar ${bar}, beat ${inBar}`);
      }
    },
    { target: inputRef }
  );

  const showFill = (seconds: number) => {
    if (fillRef.current) {
      const fraction = Math.min(1, seconds / song.seconds);
      fillRef.current.style.transform = `scaleX(${fraction.toFixed(4)})`;
    }
  };
  /** Ends a drag. A release jumps to where the thumb is; a cancelled one does not. */
  const endDrag = (input: HTMLInputElement, jump: boolean) => {
    if (!dragging.current) {
      return;
    }
    dragging.current = false;
    // The next frame puts the thumb back on the playhead if nothing jumped.
    beat.current = -1;
    if (jump) {
      mixSet.seek(Number(input.value));
    }
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const seconds = Number(event.currentTarget.value);
    if (dragging.current) {
      showFill(seconds);
    } else {
      mixSet.seek(seconds);
    }
  };
  const handlePointerDown = (event: PointerEvent<HTMLInputElement>) => {
    if (event.button !== 0 || !event.isPrimary) {
      return;
    }
    dragging.current = true;
    // Capture the pointer, so a release off the slider still ends the drag here.
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const handlePointerUp = (event: PointerEvent<HTMLInputElement>) => {
    endDrag(event.currentTarget, true);
  };
  const handlePointerCancel = (event: PointerEvent<HTMLInputElement>) => {
    endDrag(event.currentTarget, false);
  };
  const handleLostPointerCapture = (event: PointerEvent<HTMLInputElement>) => {
    endDrag(event.currentTarget, true);
  };
  // Page Up and Page Down step a bar; the browser's own step is a tenth of the song.
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const direction = PAGE_KEYS[event.key];
    if (direction) {
      event.preventDefault();
      mixSet.stepBeats(direction * song.beatsPerBar);
    }
  };

  return (
    <div className="relative h-4 w-full" data-slot="mix-set-position">
      <div className="bg-muted absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full">
        <div
          className="bg-primary/70 absolute inset-0 origin-left scale-x-0"
          ref={fillRef}
        />
        <div aria-hidden className="absolute inset-0 flex">
          {sections.map((section) => (
            <div
              className="border-background/70 flex-1 border-l first:border-l-0"
              key={section}
            />
          ))}
        </div>
      </div>
      <input
        aria-label="Song position"
        aria-valuetext="Bar 1, beat 1"
        className="focus-visible:ring-ring/50 [&::-webkit-slider-thumb]:bg-foreground [&::-moz-range-thumb]:bg-foreground absolute inset-0 h-4 w-full cursor-pointer appearance-none rounded-full bg-transparent outline-none focus-visible:ring-3 [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full"
        defaultValue={0}
        max={song.seconds - step}
        min={0}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onLostPointerCapture={handleLostPointerCapture}
        onPointerCancel={handlePointerCancel}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        ref={inputRef}
        step={step}
        type="range"
      />
    </div>
  );
};

export interface MixSetTransportProps {
  song: MixSetSong;
  mixSet: MixSet;
  className?: string;
}

/** Play, back to start, the song display, position and intensity. */
export const MixSetTransport = ({
  song,
  mixSet,
  className,
}: MixSetTransportProps) => {
  const playing = mixSet.status === "playing";
  const handlePlay = () => mixSet.toggle();
  const handleStop = () => mixSet.stop();
  const handleIntensity = (value: number) => mixSet.setIntensity(value);
  const loading = mixSet.status === "loading";
  let playIcon = <PlayIcon weight="fill" />;
  if (loading) {
    playIcon = <CircleNotchIcon className="animate-spin" />;
  } else if (playing) {
    playIcon = <PauseIcon weight="fill" />;
  }

  return (
    <div
      className={cn(
        "grid grid-cols-[auto_auto] items-center justify-between gap-3 [grid-template-areas:'buttons_knob'_'display_display'] sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:[grid-template-areas:'buttons_display_knob']",
        className
      )}
      data-slot="mix-set-transport"
    >
      <div className="flex items-center gap-2 [grid-area:buttons]">
        <Button
          aria-busy={loading || undefined}
          aria-label={playing ? "Pause" : "Play"}
          data-status={mixSet.status}
          onClick={handlePlay}
          size="icon-lg"
        >
          {playIcon}
        </Button>
        <Button
          aria-label="Back to start"
          onClick={handleStop}
          size="icon"
          variant="outline"
        >
          <SkipBackIcon weight="fill" />
        </Button>
      </div>
      <div className="grid min-w-0 gap-2 [grid-area:display]">
        <LcdDisplay className="min-w-0" size="sm">
          <LcdDisplayRow>
            <LcdDisplayValue>{song.title}</LcdDisplayValue>
            <LcdDisplayValue live>
              {STATUS_LABELS[mixSet.status]}
            </LcdDisplayValue>
          </LcdDisplayRow>
          <PositionReadout position={mixSet.position} song={song} />
          <LcdDisplayRow>
            <LcdDisplayLabel>{song.bpm} bpm</LcdDisplayLabel>
            <LcdDisplayValue>
              {layoutLabel(song, mixSet.layout)}
            </LcdDisplayValue>
          </LcdDisplayRow>
        </LcdDisplay>
        <PositionSlider mixSet={mixSet} song={song} />
      </div>
      <Knob
        className="[grid-area:knob]"
        format={percent}
        max={1}
        min={0}
        onValueChange={handleIntensity}
        resetValue={0.7}
        size="sm"
        step={0.01}
        value={mixSet.intensity}
      >
        <KnobDial>
          <KnobTrack />
          <KnobRange />
          <KnobPointer />
        </KnobDial>
        <KnobValue />
        <KnobLabel>Intensity</KnobLabel>
      </Knob>
    </div>
  );
};
