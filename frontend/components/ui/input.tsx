// Re-export FormInput as Input for backward compatibility
// It supports label, error, and hint props
export { FormInput as Input } from "./form-input"
export { FormInput as default } from "./form-input"

// For raw shadcn Input component without label, use base-input
export { Input as BaseInput } from "./base-input"
