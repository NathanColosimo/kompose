import { tagInsertSchema, tagSelectSchema } from "@kompose/db/schema/tag";
import { oc } from "@orpc/contract";
import z from "zod";
import { tagColorNames, tagIconNames } from "./colors";

export const tagIconSchema = z.enum(tagIconNames);
const tagColorSchema = z.enum(tagColorNames);

export const tagSelectSchemaWithIcon = tagSelectSchema.extend({
  color: tagColorSchema.nullable(),
  icon: tagIconSchema,
});

export type TagSelect = z.infer<typeof tagSelectSchemaWithIcon>;

export function byName(a: TagSelect, b: TagSelect) {
  return a.name.localeCompare(b.name);
}

/** Tags in an answer, the list's and a task's. Postgres may sort capitals first. */
export const tagsSchema = z
  .array(tagSelectSchemaWithIcon)
  .overwrite((tags) => tags.sort(byName));

const tagInsertSchemaWithIcon = tagInsertSchema.extend({
  color: tagColorSchema.nullable().optional(),
  icon: tagIconSchema,
  name: z.string().min(1),
});

export const createTagInputSchema = tagInsertSchemaWithIcon.omit({
  createdAt: true,
  updatedAt: true,
  userId: true,
});

const tagNotFound = { NOT_FOUND: { message: "Tag not found." } };

export const listTags = oc.input(z.object({}).optional()).output(tagsSchema);

export const createTag = oc
  .errors({ BAD_REQUEST: {}, CONFLICT: {} })
  .input(createTagInputSchema)
  .output(tagSelectSchemaWithIcon);

const updateTagInputSchema = z.object({
  /** null clears the color. */
  color: tagColorSchema.nullable().optional(),
  icon: tagIconSchema.optional(),
  id: z.uuidv7(),
  name: z.string().min(1).optional(),
});

export const updateTag = oc
  .errors({ BAD_REQUEST: {}, CONFLICT: {}, ...tagNotFound })
  .input(updateTagInputSchema)
  .output(tagSelectSchemaWithIcon);

const deleteTagInputSchema = z.object({
  id: z.uuidv7(),
});

export const deleteTag = oc
  .errors(tagNotFound)
  .input(deleteTagInputSchema)
  .output(z.null());

export const tagContract = {
  create: createTag,
  delete: deleteTag,
  list: listTags,
  update: updateTag,
};

export type CreateTagInput = z.infer<typeof createTagInputSchema>;
export type UpdateTagInput = z.infer<typeof updateTagInputSchema>;
export type TagColorName = (typeof tagColorNames)[number];
