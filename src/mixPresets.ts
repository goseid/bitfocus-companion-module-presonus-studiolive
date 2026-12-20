import type {
	CompanionPresetDefinitions,
	CompanionPresetFeedbackStyleOverride,
	CompanionPresetGroup,
	CompanionPresetSection,
	DropdownChoice,
	SomeButtonGraphicsElement,
} from "@companion-module/base";
import { combineRgb } from "@companion-module/base";
import type { ChannelTypes } from "@featherbear/presonus-studiolive-api";
import type Instance from "./index";
import { parseChannelChoice } from "./util/channelUtils";

const MASTER_PRESET_ID = "aux_mix_master";
const SEND_PRESET_ID = "aux_mix_send";
const MAIN_SOURCE_PRESET_ID = "main_mix_source";

/** Sources which every aux mix can take */
const INPUT_TYPES: ChannelTypes[] = ["LINE"];
const RETURN_TYPES: ChannelTypes[] = ["RETURN", "FXRETURN", "TALKBACK"];
/** Sources which only feed an aux mix when it is in Matrix mode */
const BUS_TYPES: ChannelTypes[] = ["AUX", "SUB", "MAIN"];
/** Returns which feed the main mix */
const MAIN_RETURN_TYPES: ChannelTypes[] = ["RETURN", "FXRETURN"];
const SUBGROUP_TYPES: ChannelTypes[] = ["SUB"];

/**
 * The coloured part of a button is a rounded panel, like a button on the console, with black either side of it so
 * neighbouring buttons on a wide surface do not run together. Everything is a percentage of the button.
 *
 * The meters sit in the black either side of the panel, close to it so they read as belonging to this button
 * rather than to its neighbour: level on the left, gain reduction on the right
 */
const PANEL_WIDTH = 80;
const PANEL_X = (100 - PANEL_WIDTH) / 2;
const PANEL_CORNER_RADIUS = 20;
const GAUGE_WIDTH = 5;
/** The gap between the panel and a meter */
const GAUGE_GAP = 1;
const LEFT_GAUGE_X = PANEL_X - GAUGE_GAP - GAUGE_WIDTH;
const RIGHT_GAUGE_X = PANEL_X + PANEL_WIDTH + GAUGE_GAP;
const TEXT_X = PANEL_X;
const TEXT_WIDTH = PANEL_WIDTH;
const REDUCTION_RANGE_DB = 20;
const GAUGE = {
	type: "gauge",
	y: 5,
	width: GAUGE_WIDTH,
	height: 90,
	orientation: "vertical",
	roundedEnds: false,
	fillEnabled: true,
	fillWidth: 100,
	trackAmount: 35,
} as const;

/** Local variables which follow the console's meters for one of the button's other local variables */
const meterVariables = (channel: string, point: "input" | "output") => [
	{
		variableType: "feedback" as const,
		variableName: "meter",
		feedbackId: "ChannelMeterLevel",
		options: { channel: local(channel), point },
	},
	{
		variableType: "feedback" as const,
		variableName: "reduction",
		feedbackId: "ChannelGainReduction",
		options: { channel: local(channel), stage: "compressor" },
	},
];

const TEXT_ELEMENT_IDS = ["name", "level", "mixname"];
const WHITE = combineRgb(255, 255, 255);

/**
 * Three lines of text over a background: what the button controls, its level, and which mix it belongs to.
 * Positions and sizes are percentages of the button, and text sizes are percentages of the line's height
 */
const layout = (background: number, name: string): SomeButtonGraphicsElement[] => {
	const line = (id: string, text: string, y: number, height: number, shrink: boolean): SomeButtonGraphicsElement => ({
		type: "text",
		id,
		name: id === "mixname" ? "Mix" : id === "level" ? "Level" : "Name",
		text,
		x: TEXT_X,
		y,
		width: TEXT_WIDTH,
		height,
		fontsize: 100,
		fontsizeAllowShrink: shrink,
		color: WHITE,
		halign: "center",
		valign: "center",
	});

	return [
		{
			type: "box",
			id: "background",
			name: "Background",
			x: PANEL_X,
			y: 0,
			width: PANEL_WIDTH,
			height: 100,
			color: background,
			cornerRadius: PANEL_CORNER_RADIUS,
		},
		line("name", name, 0, 30, true),
		line("level", "$(local:level)", 30, 40, false),
		line("mixname", "$(local:mixname)", 70, 30, true),
		{
			// Signal level, filling upwards
			...GAUGE,
			id: "meter",
			name: "Level meter",
			x: LEFT_GAUGE_X,
			value: { isExpression: true, value: "$(local:meter)" },
			min: -60,
			max: 0,
			origin: -60,
			multiColour: true,
			stops: [
				{ value: -60, color: combineRgb(0, 255, 0), gradient: false },
				{ value: -12, color: combineRgb(255, 165, 0), gradient: false },
				{ value: -3, color: combineRgb(255, 0, 0), gradient: false },
			],
		},
		{
			// Gain reduction, filling downwards from the top as the compressor works harder
			...GAUGE,
			id: "reduction",
			name: "Gain reduction meter",
			x: RIGHT_GAUGE_X,
			value: { isExpression: true, value: "0 - $(local:reduction)" },
			min: -REDUCTION_RANGE_DB,
			max: 0,
			origin: 0,
			multiColour: false,
			stops: [{ value: 0, color: combineRgb(255, 0, 0), gradient: false }],
		},
	];
};

/** A highlight which changes the background, and the colour of each line of text separately */
const highlight = (background: number, text = WHITE): CompanionPresetFeedbackStyleOverride[] => [
	{ elementId: "background", elementProperty: "color", override: background },
	...TEXT_ELEMENT_IDS.map((elementId) => ({ elementId, elementProperty: "color", override: text })),
];

/** For a feedback which returns a style, an override names the returned property to use */
const FLEXMIX_OVERRIDES: CompanionPresetFeedbackStyleOverride[] = [
	{ elementId: "background", elementProperty: "color", override: "bgcolor" },
	...TEXT_ELEMENT_IDS.map((elementId) => ({ elementId, elementProperty: "color", override: "color" })),
];

/** Use the value of one of the button's local variables for an option */
const local = (name: string, prefix = "") => ({ isExpression: true as const, value: `${prefix}$(local:${name})` });

/**
 * Rotary presets for working on the main mix or an aux mix from a surface with encoders:
 * turning changes a level, and pressing toggles the mute.
 *
 * Two template presets are shared by every button. Each one gets told which mix (and source) it is for through its
 * local variables, so a button can be repointed by editing those rather than every action and feedback
 */
export default function generateMixPresets(
	this: Instance,
	channels: DropdownChoice[],
): { structure: CompanionPresetSection[]; presets: CompanionPresetDefinitions } {
	const adjustLevel = (channel: string, mix: string | ReturnType<typeof local>, sign: "" | "-") => ({
		actionId: "adjustLevel",
		options: {
			channel: local(channel),
			mix,
			use_percentage: true,
			delta: local("step", sign),
			db_delta: 0,
			transition: 0,
		},
	});

	const presets: CompanionPresetDefinitions = {
		[MASTER_PRESET_ID]: {
			type: "layered",
			name: "Mix master level and mute",
			elements: layout(combineRgb(0, 51, 102), "Master"),
			localVariables: [
				{ variableType: "simple", variableName: "mix", startupValue: JSON.stringify(["AUX", 1]) },
				{ variableType: "simple", variableName: "step", startupValue: 2, headline: "Level change per click (%)" },
				{ variableType: "feedback", variableName: "mixname", feedbackId: "ChannelName", options: { channel: local("mix") } },
				{
					variableType: "feedback",
					variableName: "level",
					feedbackId: "ChannelLevelValue",
					options: { channel: local("mix"), mix: "", format: "text" },
				},
				...meterVariables("mix", "output"),
			],
			steps: [
				{
					down: [{ actionId: "toggleMute", options: { channel: local("mix"), mix: "" } }],
					up: [],
					rotate_left: [adjustLevel("mix", "", "-")],
					rotate_right: [adjustLevel("mix", "", "")],
				},
			],
			feedbacks: [
				{
					// The standard background of an aux mix's buttons follows its Flexmix mode
					feedbackId: "FlexmixModeColour",
					options: { channel: local("mix") },
					styleOverrides: FLEXMIX_OVERRIDES,
				},
				{
					feedbackId: "ChannelMute",
					options: { channel: local("mix"), mix: "" },
					styleOverrides: highlight(combineRgb(255, 0, 0)),
				},
			],
		},
		[SEND_PRESET_ID]: {
			type: "layered",
			name: "Send level and mute",
			elements: layout(combineRgb(0, 0, 0), "$(local:name)"),
			localVariables: [
				{ variableType: "simple", variableName: "source", startupValue: JSON.stringify(["LINE", 1]) },
				{ variableType: "simple", variableName: "mix", startupValue: JSON.stringify(["AUX", 1]) },
				{ variableType: "simple", variableName: "step", startupValue: 2, headline: "Level change per click (%)" },
				{ variableType: "feedback", variableName: "name", feedbackId: "ChannelName", options: { channel: local("source") } },
				{ variableType: "feedback", variableName: "mixname", feedbackId: "ChannelName", options: { channel: local("mix") } },
				{
					variableType: "feedback",
					variableName: "level",
					feedbackId: "ChannelLevelValue",
					options: { channel: local("source"), mix: local("mix"), format: "text" },
				},
				...meterVariables("source", "input"),
			],
			steps: [
				{
					down: [{ actionId: "toggleMute", options: { channel: local("source"), mix: local("mix") } }],
					up: [],
					rotate_left: [adjustLevel("source", local("mix"), "-")],
					rotate_right: [adjustLevel("source", local("mix"), "")],
				},
			],
			feedbacks: [
				{
					// The standard background of an aux mix's buttons follows its Flexmix mode
					feedbackId: "FlexmixModeColour",
					options: { channel: local("mix") },
					styleOverrides: FLEXMIX_OVERRIDES,
				},
				{
					feedbackId: "ChannelMute",
					options: { channel: local("source"), mix: local("mix") },
					styleOverrides: highlight(combineRgb(255, 0, 0)),
				},
				{
					// The console flashes the mute button in this case, a darker red stands in for that here
					feedbackId: "ChannelSendMutedByMain",
					options: { channel: local("source"), mix: local("mix") },
					styleOverrides: highlight(combineRgb(102, 0, 0)),
				},
			],
		},
	};

	// A source in the main mix: its own fader and mute
	presets[MAIN_SOURCE_PRESET_ID] = {
		type: "layered",
		name: "Channel level and mute",
			elements: layout(combineRgb(0, 0, 0), "$(local:name)"),
		localVariables: [
			{ variableType: "simple", variableName: "source", startupValue: JSON.stringify(["LINE", 1]) },
			{ variableType: "simple", variableName: "step", startupValue: 2, headline: "Level change per click (%)" },
			{ variableType: "feedback", variableName: "name", feedbackId: "ChannelName", options: { channel: local("source") } },
			{
				variableType: "feedback",
				variableName: "mixname",
				feedbackId: "ChannelName",
				options: { channel: JSON.stringify(["MAIN", 1]) },
			},
			{
				variableType: "feedback",
				variableName: "level",
				feedbackId: "ChannelLevelValue",
				options: { channel: local("source"), mix: "", format: "text" },
			},
			...meterVariables("source", "input"),
		],
		steps: [
			{
				down: [{ actionId: "toggleMute", options: { channel: local("source"), mix: "" } }],
				up: [],
				rotate_left: [adjustLevel("source", "", "-")],
				rotate_right: [adjustLevel("source", "", "")],
			},
		],
		feedbacks: [
			{
				feedbackId: "ChannelMute",
				options: { channel: local("source"), mix: "" },
				styleOverrides: highlight(combineRgb(255, 0, 0)),
			},
		],
	};

	const sources = channels.flatMap((choice) => {
		const selector = parseChannelChoice(String(choice.id));
		if (!selector) return [];

		// A stereo linked pair of auxes behaves as a single mix, which is controlled through its odd numbered half
		let label = choice.label;
		if (selector.type === "AUX" && this.getChannelLink(selector)) {
			if (selector.channel % 2 === 0) return [];
			label = `${choice.label}/${selector.channel + 1}`;
		}

		const consoleName = this.getChannelName(selector);
		return [
			{
				id: String(choice.id),
				type: selector.type as ChannelTypes,
				name: consoleName && consoleName !== label && consoleName !== choice.label ? `${label} (${consoleName})` : label,
			},
		];
	});

	const mainSourceGroup = (id: string, name: string, types: ChannelTypes[]): CompanionPresetGroup[] => {
		const templateValues = sources
			.filter((source) => types.includes(source.type))
			.map((source) => ({ name: source.name, value: source.id }));
		if (templateValues.length === 0) return [];

		return [
			{
				id: `main_mix_${id}`,
				type: "template",
				name,
				presetId: MAIN_SOURCE_PRESET_ID,
				templateVariableName: "source",
				templateValues,
			},
		];
	};

	const mainSections: CompanionPresetSection[] = sources
		.filter((source) => source.type === "MAIN")
		.map((main) => ({
			id: "main_mix",
			name: `${main.name} mix`,
			description: "Rotary buttons: turn to change the level, press to toggle the mute",
			keywords: ["main", "mix", "rotary", "fader"],
			definitions: [
				{
					id: "main_mix_master",
					type: "template",
					name: "Mix master",
					presetId: MASTER_PRESET_ID,
					templateVariableName: "mix",
					templateValues: [{ name: `${main.name} master`, value: main.id }],
				},
				...mainSourceGroup("inputs", "Input channels", INPUT_TYPES),
				...mainSourceGroup("returns", "Returns", MAIN_RETURN_TYPES),
				...mainSourceGroup("subgroups", "Subgroups", SUBGROUP_TYPES),
			],
		}));

	const auxSections: CompanionPresetSection[] = sources
		.filter((source) => source.type === "AUX")
		.map((mix) => {
			const sectionId = `aux_mix_${parseChannelChoice(mix.id)?.channel}`;

			const sendGroup = (id: string, name: string, types: ChannelTypes[], description?: string): CompanionPresetGroup[] => {
				const templateValues = sources
					.filter((source) => types.includes(source.type) && source.id !== mix.id)
					.map((source) => ({ name: `${source.name} to ${mix.name}`, value: source.id }));
				if (templateValues.length === 0) return [];

				return [
					{
						id: `${sectionId}_${id}`,
						type: "template",
						name,
						description,
						presetId: SEND_PRESET_ID,
						templateVariableName: "source",
						templateValues,
						commonVariableValues: { mix: mix.id },
					},
				];
			};

			return {
				id: sectionId,
				name: `${mix.name} mix`,
				description: "Rotary buttons: turn to change the level, press to toggle the mute",
				keywords: ["aux", "mix", "rotary", "matrix", "send"],
				definitions: [
					{
						id: `${sectionId}_master`,
						type: "template",
						name: "Mix master",
						presetId: MASTER_PRESET_ID,
						templateVariableName: "mix",
						templateValues: [{ name: `${mix.name} master`, value: mix.id }],
					},
					...sendGroup("inputs", "Input channels", INPUT_TYPES),
					...sendGroup("returns", "Returns and talkback", RETURN_TYPES),
					...sendGroup(
						"buses",
						"Mixes and subgroups",
						BUS_TYPES,
						"These sources only feed the mix when its FlexMix mode is set to Matrix",
					),
				],
			};
		});

	return { structure: [...mainSections, ...auxSections], presets };
}
