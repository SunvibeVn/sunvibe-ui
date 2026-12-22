/** One field the server refused, as an error body lists it: `{ errors: [{ field, message }] }`. */
export type FieldError = { field: string; message: string; allowedValues?: string[] };
