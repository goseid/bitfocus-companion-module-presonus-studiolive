import {
	FixupNumericOrVariablesValueToExpressions,
	type CompanionMigrationAction,
	type CompanionStaticUpgradeScript,
} from "@companion-module/base";
import type ConfigType from "./types/Config";

/**
 * "Set Level" and "Adjust Level" used to have a "Use Variables" checkbox with a separate text field.
 * Every option can now be switched to an expression, so the text is moved into the matching number field
 */
const VARIABLE_FIELDS: Record<string, { toggle: string; text: string; percent: string; db: string }> = {
	setLevel: { toggle: "level_use_variables", text: "level_variables", percent: "level", db: "db_level" },
	adjustLevel: { toggle: "delta_use_variables", text: "delta_variables", percent: "delta", db: "db_delta" },
};

function mergeLevelVariableFields(action: CompanionMigrationAction): boolean {
	const fields = VARIABLE_FIELDS[action.actionId];
	if (!fields) return false;

	const options = action.options;
	if (!(fields.toggle in options) && !(fields.text in options)) return false;

	const toggle = options[fields.toggle];
	if (toggle && !toggle.isExpression && toggle.value === true) {
		const usePercentage = options.use_percentage;
		const target = usePercentage && !usePercentage.isExpression && usePercentage.value === true ? fields.percent : fields.db;
		options[target] = FixupNumericOrVariablesValueToExpressions(options[fields.text] ?? { isExpression: false, value: "" });
	}

	delete options[fields.toggle];
	delete options[fields.text];
	return true;
}

export const UpgradeScripts: CompanionStaticUpgradeScript<ConfigType>[] = [
	function mergeLevelVariableOptions(_context, props) {
		return {
			updatedConfig: null,
			updatedActions: props.actions.filter(mergeLevelVariableFields),
			updatedFeedbacks: [],
		};
	},
];
