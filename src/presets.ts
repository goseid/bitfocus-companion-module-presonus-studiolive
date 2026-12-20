import type { CompanionPresetDefinitions, CompanionPresetSection, DropdownChoice } from "@companion-module/base";
import { combineRgb } from "@companion-module/base";
import generateMixPresets from "./mixPresets";
import type Instance from "./index";

const WHITE = combineRgb(255, 255, 255);
const BLACK = combineRgb(0, 0, 0);
/** The height of one line of text, as a percentage of the button's drawing area */
const LINE_HEIGHT = 28;
/** Where the text starts. A label and a one line name are roughly centred, and a two line name ends at the bottom */
const TEXT_Y = 16;

export default function generatePreset(
	this: Instance,
	channels: DropdownChoice[],
	mixes: DropdownChoice[],
): { structure: CompanionPresetSection[]; presets: CompanionPresetDefinitions } {
	const presets: CompanionPresetDefinitions = {};
	const mutePresetIds: string[] = [];
	const soloPresetIds: string[] = [];

	const getChannelDisplayVariable = (channel: DropdownChoice): string => {
		if (!channel.id) return channel.label;

		try {
			const [type, channelNumber, mixType, mixNumber] = JSON.parse(String(channel.id));
			const suffix = mixType ? `${String(mixType).toLowerCase()}${Number(mixNumber)}` : "";
			return `$(self:console_${String(type).toLowerCase()}${Number(channelNumber)}${suffix}_display_name)`;
		} catch {
			return channel.label;
		}
	};

	/**
	 * A mute or solo button: the channel's icon behind two text fields, what the button does and the channel's name.
	 *
	 * Sizes are percentages of the button's drawing area, which is the whole button or, with the top bar on, the
	 * part below it, so the layout keeps its proportions either way. Each line of text is 28% tall. The name field
	 * is two lines tall so that a long name can wrap, which is why its text size is 50%
	 */
	const toggleButton = (
		channel: DropdownChoice,
		kind: "Mute" | "Solo",
		highlight: { background: number; text: number },
	): CompanionPresetDefinitions[string] => ({
		type: "layered",
		name: `${kind} ${channel.label}`,
		elements: [
			{ type: "box", id: "background", name: "Background", x: 0, y: 0, width: 100, height: 100, color: BLACK },
			{
				type: "image",
				id: "icon",
				name: "Channel icon",
				x: 0,
				y: 0,
				width: 100,
				height: 100,
				base64Image: null,
				halign: "center",
				valign: "center",
				fillMode: "fit",
			},
			{
				type: "text",
				id: "label",
				name: "Label",
				text: kind,
				x: 0,
				y: TEXT_Y,
				width: 100,
				height: LINE_HEIGHT,
				fontsize: 100,
				fontsizeAllowShrink: true,
				color: WHITE,
				halign: "center",
				valign: "center",
			},
			{
				type: "text",
				id: "name",
				name: "Name",
				text: getChannelDisplayVariable(channel),
				x: 0,
				y: TEXT_Y + LINE_HEIGHT,
				width: 100,
				height: LINE_HEIGHT * 2,
				fontsize: 50,
				fontsizeAllowShrink: true,
				color: WHITE,
				halign: "center",
				valign: "top",
			},
		],
		feedbacks: [
			{
				// This feedback returns a style, so each override names the returned property to use
				feedbackId: "ChannelIconImage",
				options: { channel: channel.id },
				styleOverrides: [
					{ elementId: "icon", elementProperty: "base64Image", override: "png64" },
					{ elementId: "icon", elementProperty: "halign", override: "pngalignment" },
					{ elementId: "icon", elementProperty: "valign", override: "pngalignment" },
				],
			},
			{
				feedbackId: kind === "Mute" ? "ChannelMute" : "ChannelSolo",
				options: kind === "Mute" ? { channel: channel.id, mix: "" } : { channel: channel.id, state: "on" },
				styleOverrides: [
					{ elementId: "background", elementProperty: "color", override: highlight.background },
					{ elementId: "label", elementProperty: "color", override: highlight.text },
					{ elementId: "name", elementProperty: "color", override: highlight.text },
				],
			},
		],
		steps: [
			{
				down: [
					kind === "Mute"
						? { actionId: "toggleMute", options: { channel: channel.id, mix: "" } }
						: { actionId: "toggleSolo", options: { channel: channel.id } },
				],
				up: [],
			},
		],
	});

	for (const channel of channels.slice(1)) {
		mutePresetIds.push("toggle_mute-" + channel.id);
		presets["toggle_mute-" + channel.id] = toggleButton(channel, "Mute", {
			background: combineRgb(255, 0, 0),
			text: WHITE,
		});

		soloPresetIds.push("toggle_solo-" + channel.id);
		presets["toggle_solo-" + channel.id] = toggleButton(channel, "Solo", {
			background: combineRgb(255, 255, 0),
			text: BLACK,
		});
	}

	const structure: CompanionPresetSection[] = [
		{
			id: "mute",
			name: "Mute / Unmute Channel",
			definitions: mutePresetIds,
		},
		{
			id: "solo",
			name: "Solo / Unsolo Channel",
			definitions: soloPresetIds,
		},
	];

	const mixPresets = generateMixPresets.call(this, channels);

	return {
		structure: [...structure, ...mixPresets.structure],
		presets: { ...presets, ...mixPresets.presets },
	};
}
