import type { ChannelSelector, ChannelTypes } from "@featherbear/presonus-studiolive-api";

/**
 * The console streams its meters over UDP, about 20 times a second, as frames of 16 bit values.
 *
 * A frame is a list of values followed by descriptors, each saying which run of values belongs to a channel type
 * and a point in its channel strip. A run only reaches as far as the last channel with something to show, so a
 * channel past the end of its run is at rest.
 *
 * - `levl` frames hold signal levels, as a fraction of full scale
 * - `redu` frames hold gain reduction, as the gain being applied (full scale is no reduction)
 * - `rtan` frames hold the real time analyser, which is not used here
 */

const HEADER = Buffer.from("UC\x00\x01", "latin1");
const FULL_SCALE = 65535;
/** The lowest level a 16 bit value can express */
const FLOOR_DB = -96;

/** The channel type numbers used in meter frames. Returns, FX returns and talkback are not mapped yet */
const METER_TYPES: Partial<Record<ChannelTypes, number>> = {
	LINE: 0,
	AUX: 4,
	SUB: 6,
	MAIN: 7,
};

export type MeterPoint = "input" | "output" | "postfader";
export type ReductionStage = "compressor" | "gate" | "all";

const LEVEL_STAGES: Record<MeterPoint, number> = {
	input: 0,
	/** After the channel's processing, at the output of its limiter */
	output: 5,
	/** Only input channels report this */
	postfader: 6,
};

const REDUCTION_STAGES: Record<Exclude<ReductionStage, "all">, number> = {
	gate: 1,
	compressor: 2,
};

type MeterGroups = Map<number, Map<number, number[]>>;

const toDb = (value: number): number => {
	if (value <= 0) return FLOOR_DB;
	return Math.max(FLOOR_DB, Math.round(200 * Math.log10(value / FULL_SCALE)) / 10);
};

export class MeterStore {
	#levels: MeterGroups = new Map();
	#reductions: MeterGroups = new Map();
	#lastFrames = new Map<string, Buffer>();
	#changed = false;

	/** How many frames have arrived, to tell whether the stream is still running */
	frames = 0;

	reset(): void {
		this.#levels.clear();
		this.#reductions.clear();
		this.#lastFrames.clear();
		this.#changed = true;
	}

	/** Whether any meter changed since the last time this was asked */
	takeChanged(): boolean {
		const changed = this.#changed;
		this.#changed = false;
		return changed;
	}

	handleFrame(frame: Buffer): void {
		if (frame.length < 21 || !frame.subarray(0, 4).equals(HEADER)) return;
		if (frame.subarray(6, 8).toString("latin1") !== "MS") return;

		const kind = frame.subarray(12, 16).toString("latin1");
		if (kind !== "levl" && kind !== "redu") return;
		this.frames++;

		const last = this.#lastFrames.get(kind);
		if (last?.equals(frame)) return;
		this.#lastFrames.set(kind, Buffer.from(frame));

		const valueCount = frame.readUInt16LE(18);
		const descriptorsAt = 20 + valueCount * 2;
		if (descriptorsAt >= frame.length) return;
		const descriptorCount = frame[descriptorsAt];
		if (descriptorsAt + 1 + descriptorCount * 6 > frame.length) return;

		const groups: MeterGroups = new Map();
		for (let i = 0; i < descriptorCount; i++) {
			const at = descriptorsAt + 1 + i * 6;
			const type = frame[at];
			const stage = frame[at + 1];
			const offset = frame.readUInt16LE(at + 2);
			const count = frame.readUInt16LE(at + 4);
			if (offset + count > valueCount) continue;

			const values: number[] = [];
			for (let j = 0; j < count; j++) values.push(frame.readUInt16LE(20 + (offset + j) * 2));

			let stages = groups.get(type);
			if (!stages) groups.set(type, (stages = new Map()));
			stages.set(stage, values);
		}

		if (kind === "levl") this.#levels = groups;
		else this.#reductions = groups;
		this.#changed = true;
	}

	/**
	 * The signal level of a channel in dB relative to full scale, or null if this kind of channel is not metered
	 */
	getLevelDb(selector: ChannelSelector, point: MeterPoint): number | null {
		const type = METER_TYPES[selector.type];
		if (type === undefined) return null;

		const values = this.#levels.get(type)?.get(LEVEL_STAGES[point] ?? LEVEL_STAGES.input) ?? [];
		// The main mix reports its left and right sides
		const value = selector.type === "MAIN" ? Math.max(0, ...values) : (values[selector.channel - 1] ?? 0);
		return toDb(value);
	}

	/**
	 * How much a channel's dynamics are turning it down, in dB (0 for none), or null if this kind of channel is
	 * not metered
	 */
	getReductionDb(selector: ChannelSelector, stage: ReductionStage): number | null {
		const type = METER_TYPES[selector.type];
		if (type === undefined) return null;

		const stages = this.#reductions.get(type);
		if (!stages) return 0;

		const gainOf = (values: number[] | undefined): number => {
			if (!values) return FULL_SCALE;
			if (selector.type === "MAIN") return values.length ? Math.min(...values) : FULL_SCALE;
			return values[selector.channel - 1] ?? FULL_SCALE;
		};

		let db = 0;
		if (stage === "all") {
			for (const values of stages.values()) db += toDb(gainOf(values));
		} else {
			db = toDb(gainOf(stages.get(REDUCTION_STAGES[stage] ?? REDUCTION_STAGES.compressor)));
		}

		return Math.round(-db * 10) / 10 || 0;
	}
}
