"use client";

import {
  ChannelStrip,
  ChannelStripControls,
  ChannelStripDescription,
  ChannelStripFader,
  ChannelStripHeader,
  ChannelStripMeter,
  ChannelStripText,
  ChannelStripTitle,
  ChannelStripValue,
} from "@/components/ui/channel-strip";
import { MuteToggle, SoloToggle } from "@/components/ui/channel-toggle";
import {
  Fader,
  FaderRange,
  FaderThumb,
  FaderTrack,
} from "@/components/ui/fader";
import { LevelMeter } from "@/components/ui/level-meter";
import { PanControl } from "@/components/ui/pan-control";
import type { Mixer } from "@/hooks/use-mixer";
import { formatDb } from "@/lib/audio/decibels";
import type { FrameSource, MeterFrame } from "@/lib/audio/types";

export interface MixSetStripProps {
  id: string;
  title: string;
  description: string;
  mixer: Mixer;
  meter: FrameSource<MeterFrame>;
  /** Silenced because another strip on screen is soloed. */
  dimmed: boolean;
}

/** One engine output: a stereo meter fed by its own tap, fader, pan, mute and solo. */
export const MixSetStrip = ({
  id,
  title,
  description,
  mixer,
  meter,
  dimmed,
}: MixSetStripProps) => {
  const channel = mixer.channel(id);
  if (!channel) {
    return null;
  }
  return (
    <ChannelStrip
      data-strip={id}
      dimmed={dimmed}
      muted={channel.muted}
      solo={channel.solo}
    >
      <ChannelStripHeader>
        <ChannelStripText>
          <ChannelStripTitle>{title}</ChannelStripTitle>
          <ChannelStripDescription>{description}</ChannelStripDescription>
        </ChannelStripText>
      </ChannelStripHeader>
      <ChannelStripMeter>
        <LevelMeter
          aria-label={`${title} level`}
          channelCount={2}
          className="h-full"
          size="sm"
          source={meter}
        />
      </ChannelStripMeter>
      <ChannelStripFader>
        <Fader
          aria-label={`${title} volume`}
          max={6}
          min={-60}
          onValueChange={(gainDb) => mixer.setGain(id, gainDb)}
          silenceAtMin
          size="sm"
          taper="audio"
          value={channel.gainDb}
        >
          <FaderTrack>
            <FaderRange />
            <FaderThumb />
          </FaderTrack>
        </Fader>
      </ChannelStripFader>
      <ChannelStripValue>
        {formatDb(channel.gainDb, { floorDb: -60 })}
      </ChannelStripValue>
      <ChannelStripControls className="flex-col">
        <PanControl
          aria-label={`${title} pan`}
          className="w-full"
          onValueChange={(pan) => mixer.setPan(id, pan)}
          size="sm"
          value={channel.pan}
        />
        <div className="flex gap-1">
          <MuteToggle
            aria-label={`Mute ${title}`}
            onPressedChange={(muted) => mixer.setMuted(id, muted)}
            pressed={channel.muted}
            size="sm"
          >
            M
          </MuteToggle>
          <SoloToggle
            aria-label={`Solo ${title}`}
            onPressedChange={(solo) => mixer.setSolo(id, solo)}
            pressed={channel.solo}
            size="sm"
          >
            S
          </SoloToggle>
        </div>
      </ChannelStripControls>
    </ChannelStrip>
  );
};
