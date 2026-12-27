import crypto from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AppDatabase } from "../db.js";
import type { AnnotationRecord } from "../types.js";

export interface AnnotationsRouteDeps {
  db: AppDatabase;
}

const MAX_ANNOTATIONS_PER_REPLAY = 500;
const MAX_STROKE_POINTS = 2000;
const MAX_COORD_ABS = 100_000;
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
const SAFE_COLOR_REGEX = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\))$/;

const worldPointSchema = z.object({
  x: z.number().finite().min(-MAX_COORD_ABS).max(MAX_COORD_ABS),
  z: z.number().finite().min(-MAX_COORD_ABS).max(MAX_COORD_ABS),
});

const safeColorSchema = z
  .string()
  .trim()
  .max(64)
  .regex(SAFE_COLOR_REGEX, "Color must be a valid hex or rgb/rgba value");

const geometrySchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("polyline"),
    points: z.array(worldPointSchema).min(1).max(MAX_STROKE_POINTS),
    color: safeColorSchema.optional(),
  }),
  z.object({
    type: z.literal("polygon"),
    points: z.array(worldPointSchema).min(3).max(MAX_STROKE_POINTS),
    color: safeColorSchema.optional(),
  }),
  z.object({
    type: z.literal("stroke"),
    points: z.array(worldPointSchema).min(1).max(MAX_STROKE_POINTS),
    color: safeColorSchema.optional(),
  }),
  z.object({
    type: z.literal("arrow"),
    from: worldPointSchema,
    to: worldPointSchema,
    color: safeColorSchema.optional(),
  }),
  z.object({
    type: z.literal("line"),
    from: worldPointSchema,
    to: worldPointSchema,
    color: safeColorSchema.optional(),
  }),
  z.object({
    type: z.literal("circle"),
    center: worldPointSchema,
    radiusM: z.number().finite().positive().max(500),
    color: safeColorSchema.optional(),
  }),
  z.object({
    type: z.literal("pin"),
    point: worldPointSchema,
    color: safeColorSchema.optional(),
  }),
]);

const annotationKindSchema = z.enum([
  "stroke",
  "polyline",
  "polygon",
  "arrow",
  "line",
  "circle",
  "pin",
]);

const createAnnotationSchema = z.object({
  roundLabel: z.string().trim().max(64).nullable().optional(),
  tMs: z.number().int().min(0).max(MAX_DURATION_MS).nullable().optional(),
  kind: annotationKindSchema.optional().default("stroke"),
  geometry: geometrySchema,
  label: z.string().trim().max(300).nullable().optional(),
  color: safeColorSchema.nullable().optional(),
});

const patchAnnotationSchema = z
  .object({
    roundLabel: z.string().trim().max(64).nullable().optional(),
    tMs: z.number().int().min(0).max(MAX_DURATION_MS).nullable().optional(),
    kind: annotationKindSchema.optional(),
    geometry: geometrySchema.optional(),
    label: z.string().trim().max(300).nullable().optional(),
    color: safeColorSchema.nullable().optional(),
  })
  .refine((val) => Object.keys(val).length > 0, {
    message: "At least one field must be provided to update",
  });

export const annotationsRoutes: FastifyPluginAsync<AnnotationsRouteDeps> = async (fastify, opts) => {
  const { db } = opts;

  fastify.get<{ Params: { replayId: string } }>(
    "/api/annotations/:replayId",
    async (request, reply) => {
      const replay = db.getReplaySummaryById(request.params.replayId);
      if (!replay) {
        return reply.code(404).send({ error: "Replay not found" });
      }
      return {
        replayId: request.params.replayId,
        annotations: db.listAnnotations(request.params.replayId),
      };
    },
  );

  fastify.post<{ Params: { replayId: string } }>(
    "/api/annotations/:replayId",
    async (request, reply) => {
      const replay = db.getReplaySummaryById(request.params.replayId);
      if (!replay) {
        return reply.code(404).send({ error: "Replay not found" });
      }
      const existing = db.listAnnotations(request.params.replayId);
      if (existing.length >= MAX_ANNOTATIONS_PER_REPLAY) {
        return reply.code(429).send({
          error: `Annotation limit reached (${MAX_ANNOTATIONS_PER_REPLAY} per replay)`,
        });
      }
      const body = createAnnotationSchema.parse(request.body);
      const maxTMs = Math.max((replay.meta.durationMs ?? 0) + 60_000, MAX_DURATION_MS);
      if (body.tMs !== undefined && body.tMs !== null && body.tMs > maxTMs) {
        return reply.code(400).send({ error: "Timestamp exceeds replay duration" });
      }
      const annotation: AnnotationRecord = {
        id: crypto.randomUUID(),
        replayId: request.params.replayId,
        roundLabel: body.roundLabel ?? null,
        tMs: body.tMs ?? null,
        kind: body.kind,
        geometry: body.geometry,
        label: body.label ?? null,
        color: body.color ?? "#ef4444",
        createdAt: Date.now(),
      };
      db.insertAnnotation(annotation);
      return reply.code(201).send({ annotation });
    },
  );

  const handlePatch = async (
    request: { params: { replayId: string; annotationId: string }; body: unknown },
    reply: { code: (status: number) => { send: (payload: unknown) => unknown } },
  ) => {
    const replay = db.getReplaySummaryById(request.params.replayId);
    if (!replay) {
      return reply.code(404).send({ error: "Replay not found" });
    }
    const existing = db
      .listAnnotations(request.params.replayId)
      .find((a) => a.id === request.params.annotationId);
    if (!existing) {
      return reply.code(404).send({ error: "Annotation not found" });
    }
    const body = patchAnnotationSchema.parse(request.body);
    const updated: AnnotationRecord = {
      ...existing,
      roundLabel: body.roundLabel !== undefined ? body.roundLabel : existing.roundLabel,
      tMs: body.tMs !== undefined ? body.tMs : existing.tMs,
      kind: body.kind !== undefined ? body.kind : existing.kind,
      geometry: body.geometry !== undefined ? body.geometry : existing.geometry,
      label: body.label !== undefined ? body.label : existing.label,
      color: body.color !== undefined ? body.color : existing.color,
    };
    db.upsertAnnotation(updated);
    return { annotation: updated };
  };

  fastify.patch<{ Params: { replayId: string; annotationId: string } }>(
    "/api/annotations/:replayId/:annotationId",
    handlePatch,
  );

  // Alias matching RESTful replay-nested path for parity
  fastify.patch<{ Params: { replayId: string; annotationId: string } }>(
    "/api/replays/:replayId/annotations/:annotationId",
    handlePatch,
  );

  fastify.delete<{ Params: { replayId: string; annotationId: string } }>(
    "/api/annotations/:replayId/:annotationId",
    async (request, reply) => {
      const deleted = db.deleteAnnotation(request.params.replayId, request.params.annotationId);
      if (!deleted) {
        return reply.code(404).send({ error: "Annotation not found" });
      }
      return {
        deleted: true,
        id: request.params.annotationId,
      };
    },
  );
};
