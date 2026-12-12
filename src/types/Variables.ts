/**
 * A variable as tracked internally by the module.
 * These get converted into the keyed object format which Companion expects when they are registered
 */
export type VariableEntry = {
    variableId: string
    name: string
}
