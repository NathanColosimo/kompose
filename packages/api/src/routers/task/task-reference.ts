import { Temporal } from "temporal-polyfill";
import z from "zod";

const reference = z.union([
  z.object({ id: z.uuidv7() }),
  z.object({
    seriesId: z.uuidv7(),
    originalDate: z.instanceof(Temporal.PlainDate),
  }),
]);

export const taskIdSchema = z.union([
  z.uuidv7(),
  z.templateLiteral([z.uuidv7(), "@", z.iso.date()]),
]);

export const taskReference = z.codec(taskIdSchema, reference, {
  decode: (value) => {
    const at = value.indexOf("@");
    if (at === -1) {
      return { id: value };
    }
    return {
      seriesId: value.slice(0, at),
      originalDate: Temporal.PlainDate.from(value.slice(at + 1)),
    };
  },
  encode: (value) =>
    "id" in value ? value.id : `${value.seriesId}@${value.originalDate}`,
});
