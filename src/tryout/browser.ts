/**
 * Browser entry of the try-out page: the real recommend() with the template
 * writers, over the knowledge the build embedded. No rules live here.
 */

import type { RecommendationCollection } from "../engine/outfit-types";
import { TemplateOutfitWriter } from "../engine/outfit-writer";
import { recommend } from "../engine/recommend";
import { TemplateConceptWriter } from "../engine/writer";
import { KnowledgeStore } from "../knowledge/store";

export type EmbeddedKnowledge = Pick<KnowledgeStore, "snapshot" | "sources" | "evidence">;

export function createEngine(knowledge: EmbeddedKnowledge) {
  const store = new KnowledgeStore(knowledge.snapshot, knowledge.sources, knowledge.evidence);
  return {
    recommend: (context: unknown, asOf: string): Promise<RecommendationCollection> =>
      recommend(context, store, { asOf, conceptWriter: new TemplateConceptWriter(), outfitWriter: new TemplateOutfitWriter() }),
  };
}
