/**
 * GUMSHOE Mystery Board - Affinity Calculation Engine
 * Computes edge weights using Jaccard Similarity based on shared structural metadata
 * between connected clue nodes (investigative ability tags, NPC targets, locations, etc.).
 *
 * Jaccard Index: J(A, B) = |A ∩ B| / |A ∪ B|
 * Where A and B are the attribute sets of the source and target nodes.
 *
 * The resulting affinity score (0.0 - 1.0) is stored on each edge and drives:
 *  - Spring stiffness in the force-directed layout
 *  - Visual rendering (line width, opacity) when renderAffinityWeights is enabled
 */

import { EdgeRegistry } from "./edge-registry.mjs";

const MODULE_ID = "gumshoe-mystery-board";

export class AffinityEngine {

  /* -------------------------------------------- */
  /*  Public API                                  */
  /* -------------------------------------------- */

  /**
   * Recalculate affinity weights for all edges in the registry.
   * Should be called when nodes are added/removed or metadata changes.
   * @returns {Promise<void>}
   */
  static async recalculateAll() {
    const edges = EdgeRegistry.getAll();
    if (edges.length === 0) return;

    const weightMap = new Map();

    for (const edge of edges) {
      const weight = this.#computeEdgeAffinity(edge.source, edge.target);
      weightMap.set(edge.id, weight);
    }

    await EdgeRegistry.updateAffinityWeights(weightMap);
    console.log(`${MODULE_ID} | AffinityEngine recalculated ${weightMap.size} edges`);
  }

  /**
   * Recalculate affinity for all edges connected to a specific node.
   * Efficient partial recalculation when a single node's metadata changes.
   * @param {string} nodeId - JournalEntry ID
   * @returns {Promise<void>}
   */
  static async recalculateForNode(nodeId) {
    const edges = EdgeRegistry.getEdgesForNode(nodeId);
    if (edges.length === 0) return;

    const weightMap = new Map();

    for (const edge of edges) {
      const weight = this.#computeEdgeAffinity(edge.source, edge.target);
      weightMap.set(edge.id, weight);
    }

    await EdgeRegistry.updateAffinityWeights(weightMap);
  }

  /**
   * Compute the affinity between two nodes without persisting.
   * Useful for preview/display purposes.
   * @param {string} nodeA - JournalEntry ID
   * @param {string} nodeB - JournalEntry ID
   * @returns {number} Affinity score 0.0 - 1.0
   */
  static computeAffinity(nodeA, nodeB) {
    return this.#computeEdgeAffinity(nodeA, nodeB);
  }

  /* -------------------------------------------- */
  /*  Core Computation                            */
  /* -------------------------------------------- */

  /**
   * Compute the Jaccard Similarity Index between two clue nodes.
   * Extracts attribute sets from journal entry flags and content metadata.
   * @param {string} sourceId
   * @param {string} targetId
   * @returns {number} 0.0 - 1.0
   */
  static #computeEdgeAffinity(sourceId, targetId) {
    const sourceAttrs = this.#extractAttributeSet(sourceId);
    const targetAttrs = this.#extractAttributeSet(targetId);

    if (sourceAttrs.size === 0 && targetAttrs.size === 0) return 0;

    return this.#jaccardIndex(sourceAttrs, targetAttrs);
  }

  /**
   * Calculate the Jaccard Index between two sets.
   * J(A, B) = |A ∩ B| / |A ∪ B|
   * @param {Set<string>} setA
   * @param {Set<string>} setB
   * @returns {number}
   */
  static #jaccardIndex(setA, setB) {
    if (setA.size === 0 && setB.size === 0) return 0;

    let intersectionSize = 0;
    for (const item of setA) {
      if (setB.has(item)) intersectionSize++;
    }

    const unionSize = setA.size + setB.size - intersectionSize;
    if (unionSize === 0) return 0;

    return intersectionSize / unionSize;
  }

  /* -------------------------------------------- */
  /*  Attribute Extraction                        */
  /* -------------------------------------------- */

  /**
   * Extract a normalized attribute set from a JournalEntry's flags and metadata.
   * Attributes include:
   *  - Investigative ability tag
   *  - NPC names (extracted from content keywords)
   *  - Location identifiers
   *  - Custom user-defined tags
   *  - Page names within the journal
   * @param {string} journalId
   * @returns {Set<string>}
   */
  static #extractAttributeSet(journalId) {
    const journal = game.journal.get(journalId);
    if (!journal) return new Set();

    const attributes = new Set();

    // 1. Investigative Ability Tag (primary GUMSHOE mechanic)
    const investigativeTag = journal.getFlag(MODULE_ID, "investigativeTag");
    if (investigativeTag) {
      attributes.add(`ability:${this.#normalize(investigativeTag)}`);
    }

    // 2. Custom metadata tags (stored as comma-separated in a flag)
    const customTags = journal.getFlag(MODULE_ID, "metadataTags");
    if (customTags && typeof customTags === "string") {
      const tags = customTags.split(",").map((t) => t.trim()).filter(Boolean);
      for (const tag of tags) {
        attributes.add(`tag:${this.#normalize(tag)}`);
      }
    }

    // 3. NPC references (stored as a flag array)
    const npcRefs = journal.getFlag(MODULE_ID, "npcReferences");
    if (Array.isArray(npcRefs)) {
      for (const npc of npcRefs) {
        attributes.add(`npc:${this.#normalize(npc)}`);
      }
    }

    // 4. Location identifiers (stored as a flag)
    const location = journal.getFlag(MODULE_ID, "locationId");
    if (location) {
      attributes.add(`location:${this.#normalize(location)}`);
    }

    // 5. Journal page names (structural metadata)
    if (journal.pages?.size > 0) {
      for (const page of journal.pages) {
        // Use page name as a structural attribute
        attributes.add(`page:${this.#normalize(page.name)}`);
      }
    }

    // 6. Visual style (mild affinity between same-type clues)
    const visualStyle = journal.getFlag(MODULE_ID, "visualStyle");
    if (visualStyle) {
      attributes.add(`style:${visualStyle}`);
    }

    return attributes;
  }

  /* -------------------------------------------- */
  /*  Extended Analysis                           */
  /* -------------------------------------------- */

  /**
   * Compute a pairwise affinity matrix for all nodes on the board.
   * Returns a Map of "nodeA:nodeB" -> affinity for all pairs.
   * Useful for identifying clusters and suggesting connections.
   * @returns {Map<string, number>}
   */
  static computeAffinityMatrix() {
    const connectedIds = Array.from(EdgeRegistry.getConnectedNodeIds());
    const matrix = new Map();

    for (let i = 0; i < connectedIds.length; i++) {
      for (let j = i + 1; j < connectedIds.length; j++) {
        const key = `${connectedIds[i]}:${connectedIds[j]}`;
        const affinity = this.#computeEdgeAffinity(connectedIds[i], connectedIds[j]);
        matrix.set(key, affinity);
      }
    }

    return matrix;
  }

  /**
   * Suggest potential connections based on high affinity between unconnected nodes.
   * Returns node pairs with affinity above the threshold that don't have an existing edge.
   * @param {number} threshold - Minimum affinity to suggest (default: 0.3)
   * @returns {Array<{source: string, target: string, affinity: number}>}
   */
  static suggestConnections(threshold = 0.3) {
    const allNodeIds = Array.from(EdgeRegistry.getConnectedNodeIds());

    // Also include board nodes that may not have edges yet
    for (const journal of game.journal) {
      if (journal.getFlag(MODULE_ID, "isClueNode")) {
        allNodeIds.push(journal.id);
      }
    }

    // Deduplicate
    const uniqueIds = [...new Set(allNodeIds)];
    const suggestions = [];

    for (let i = 0; i < uniqueIds.length; i++) {
      for (let j = i + 1; j < uniqueIds.length; j++) {
        // Skip if already connected
        const existing = EdgeRegistry.getEdgesBetween(uniqueIds[i], uniqueIds[j]);
        if (existing.length > 0) continue;

        const affinity = this.#computeEdgeAffinity(uniqueIds[i], uniqueIds[j]);
        if (affinity >= threshold) {
          suggestions.push({
            source: uniqueIds[i],
            target: uniqueIds[j],
            affinity
          });
        }
      }
    }

    // Sort by affinity descending
    suggestions.sort((a, b) => b.affinity - a.affinity);
    return suggestions;
  }

  /* -------------------------------------------- */
  /*  Utilities                                   */
  /* -------------------------------------------- */

  /**
   * Normalize a string for consistent set comparison.
   * Lowercases and trims whitespace.
   * @param {string} str
   * @returns {string}
   */
  static #normalize(str) {
    return str.toLowerCase().trim();
  }
}
