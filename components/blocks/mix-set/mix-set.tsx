"use client";

// Held from the public registry until after audiocn launches (OrcDev's decision 4 in
// the mix set plan): this block is not in registry.json and not in public/r. Its docs
// page is the showcase. See lib/walzer/README.md for the Walzer pin and licences.

import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { useEffect, useEffectEvent, useRef } from "react";

import { Button } from "@/components/ui/button";
import {
  Mixer,
  MixerActions,
  MixerChannels,
  MixerHeader,
  MixerMaster,
  MixerSeparator,
  MixerTitle,
} from "@/components/ui/mixer";
import { useMixer } from "@/hooks/use-mixer";
import { mixerChannelsFor, shortcutFor } from "@/lib/mix-set/controls";
import type { MixSetSong } from "@/lib/mix-set/controls";
import { KANAL_FABLE } from "@/lib/mix-set/kanal-fable";
import { cn } from "@/lib/utils";
import type { StemLayout } from "@/lib/walzer/stems";

import { MixSetMaster } from "./mix-set-master";
import { MixSetStrip } from "./mix-set-strip";
import { MixSetTransport } from "./mix-set-transport";
import { useMixSet } from "./use-mix-set";

const MASTER_HEADROOM_DB = -2;
/** Where public/walzer is served unless `base` says otherwise. */
const DEFAULT_BASE = "/walzer/";

export interface MixSetProps {
  /** The song and how its strips are named. Default Kanal (Fable). */
  song?: MixSetSong;
  /** Where public/walzer is served. Default `/walzer/`. */
  base?: string;
  /** `auto` picks ten stems, four layers or one mix for the device. */
  layout?: StemLayout | "auto";
  /** Saves faders, pans, mutes and solos to `localStorage` under this key. */
  persistKey?: string;
  className?: string;
}

/**
 * A mix set: Walzer plays a song, one engine per stem, and every stem gets an audiocn
 * strip with its own meter, fader, pan, mute and solo into the song's master. Nothing
 * loads until Play.
 */
export const MixSet = ({
  song = KANAL_FABLE,
  base,
  layout = "auto",
  persistKey,
  className,
}: MixSetProps) => {
  const mixer = useMixer({
    channels: mixerChannelsFor(song),
    // Walzer masters songs to a -1 dBFS ceiling, where the clip light starts: a
    // little headroom keeps the light for real overs.
    master: { gainDb: MASTER_HEADROOM_DB },
    persistKey,
  });
  const mixSet = useMixSet({
    base,
    layout,
    mixerState: mixer.state,
    song,
  });
  const walzerBase = base ?? DEFAULT_BASE;

  const rootRef = useRef<HTMLElement>(null);

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || !(event.target instanceof HTMLElement)) {
      return;
    }
    const { target } = event;
    const action = shortcutFor(
      event.key,
      {
        isContentEditable: target.isContentEditable,
        role: target.getAttribute("role"),
        tagName: target.tagName,
        type: target instanceof HTMLInputElement ? target.type : undefined,
      },
      {
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        repeat: event.repeat,
        shiftKey: event.shiftKey,
      }
    );
    if (!action) {
      return;
    }
    event.preventDefault();
    if (action === "toggle") {
      mixSet.toggle();
    } else if (action === "stop") {
      mixSet.stop();
    } else {
      mixSet.stepBeats((action === "next-bar" ? 1 : -1) * song.beatsPerBar);
    }
  });
  const handleReach = useEffectEvent(() => mixSet.prefetch());

  // Shortcuts work anywhere inside the mix set, and the engine's code starts loading
  // when the reader reaches for it. Its audio waits for Play.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => handleShortcut(event);
    const onReach = () => handleReach();
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("focusin", onReach);
    root.addEventListener("pointerenter", onReach);
    return () => {
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("focusin", onReach);
      root.removeEventListener("pointerenter", onReach);
    };
  }, []);

  return (
    <section
      aria-label={`Mix set: ${song.title}`}
      className={cn("grid w-full min-w-0 gap-4", className)}
      data-slot="mix-set"
      ref={rootRef}
    >
      <MixSetTransport mixSet={mixSet} song={song} />
      {mixSet.error ? (
        <p className="text-destructive text-sm" role="alert">
          {mixSet.error}
        </p>
      ) : null}
      <Mixer className="h-[26rem] min-w-0" orientation="vertical">
        <MixerHeader>
          <MixerTitle>Mix</MixerTitle>
          <MixerActions>
            <Button
              aria-label="Reset mix"
              onClick={() => mixer.reset()}
              size="icon-sm"
              variant="ghost"
            >
              <ArrowCounterClockwiseIcon />
            </Button>
          </MixerActions>
        </MixerHeader>
        <MixerChannels className="snap-x">
          {mixSet.strips.map((strip) => (
            <MixSetStrip
              description={strip.description}
              dimmed={mixSet.isDimmed(strip.id)}
              id={strip.id}
              key={strip.id}
              meter={mixSet.meters.strip(strip.id).meter}
              mixer={mixer}
              title={strip.title}
            />
          ))}
        </MixerChannels>
        <MixerSeparator />
        <MixerMaster>
          <MixSetMaster
            meter={mixSet.meters.master.meter}
            mixer={mixer}
            resetDb={MASTER_HEADROOM_DB}
          />
        </MixerMaster>
      </Mixer>
      <p className="text-muted-foreground text-xs">
        Music: {song.credit.song} from{" "}
        <a
          className="underline underline-offset-2"
          href="https://github.com/DominikScholz/walzer"
          rel="noopener noreferrer"
          target="_blank"
        >
          Walzer
        </a>{" "}
        by {song.credit.author} ({song.credit.license}). Engine notices,
        including ZzFX (MIT):{" "}
        <a
          className="underline underline-offset-2"
          href={`${walzerBase}LICENSE.txt`}
          rel="noopener noreferrer"
          target="_blank"
        >
          licence
        </a>
        ,{" "}
        <a
          className="underline underline-offset-2"
          href={`${walzerBase}THIRD_PARTY_NOTICES.txt`}
          rel="noopener noreferrer"
          target="_blank"
        >
          notices
        </a>
        . Samples CC0 and Unlicense:{" "}
        <a
          className="underline underline-offset-2"
          href={`${walzerBase}audio/SOURCES.txt`}
          rel="noopener noreferrer"
          target="_blank"
        >
          sources
        </a>
        . Space plays and pauses, Home goes back to the start, [ and ] step a
        bar.
      </p>
    </section>
  );
};
