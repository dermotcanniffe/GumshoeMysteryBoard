/**
 * GUMSHOE Mystery Board - Edge Registry
 * Master Edge Registry managing the adjacency list of connections between clue nodes.
 * Stored as a world-scoped setting for persistence and multi-client synchronization.
 */

const MODULE_ID = "gumshoe-mystery-board";

export class EdgeRegistry {

  /** @type {Map<string, EdgeData>} */
  static #edges = new Map();

  /** @type {boolean} */
  static #initialized = false;

  /* -------------------------------------------- */
  /*  Initialization                              */
  /* -------------------------------------------- */

  /**
   * Load the edge registry from world settings into the local cache.
   */
  static initialize() {
    if (this.#initialized) return;
    const stored = game.settings.get(MODULE_ID, "edgeRegistry");
    const edgeArray = stored?.edges ?? [];
    this.#edges.clear();
    for (const edge of edgeArray) {
      this.#edges.set(edge.id, edge);
    }
    this.#initialized = true;
    console.log(`${MODULE_ID} | EdgeRegistry initialized with ${this.#edges.size} edges`);
  }

  /* -------------------------------------------- */
  /*  CRUD Operations                             */
  /* -------------------------------------------- */

  /**
   * Retrieve all edges as an array.
   * @returns {EdgeData[]}
   */
  static getAll() {
    return Array.from(this.#edges.values());
  }

  /**
   * Retrieve a single edge by ID.
   * @param {string} edgeId
   * @returns {EdgeData|undefined}
   */
  static get(edgeId) {
    return this.#edges.get(edgeId);
  }

  /**
   * Get all edges connected to a specific node.
   * @param {string} nodeId - The JournalEntry document ID
   * @returns {EdgeData[]}
   */
  static getEdgesForNode(nodeId) {
    return this.getAll().filter(
      (edge) => edge.source === nodeId || edge.target === nodeId
    );
  }

  /**
   * Get all edges connecting two specific nodes.
   * @param {string} nodeA
   * @param {string} nodeB
   * @returns {EdgeData[]}
   */
  static getEdgesBetween(nodeA, nodeB) {
    return this.getAll().filter(
      (edge) =>
        (edge.source === nodeA && edge.target === nodeB) ||
        (edge.source === nodeB && edge.target === nodeA)
    );
  }

  /**
   * Create a new edge and persist to world settings.
   * @param {object} data - Partial edge data (source, target, label, style)
   * @returns {Promise<EdgeData>} The created edge with generated ID
   */
  static async create(data) {
    const edge = {
      id: foundry.utils.randomID(16),
      source: data.source,
      target: data.target,
      label: data.label ?? "",
      affinityWeight: data.affinityWeight ?? 0,
      style: {
        color: data.style?.color ?? "#dc143c",
        dash: data.style?.dash ?? false
      }
    };

    this.#edges.set(edge.id, edge);
    await this.#persist();

    // Emit socket event for real-time sync
    this.#emitSocket("edgeCreate", { edge });

    console.log(`${MODULE_ID} | Edge created: ${edge.id} (${edge.source} -> ${edge.target})`);
    return edge;
  }

  /**
   * Update an existing edge.
   * @param {string} edgeId
   * @param {object} updates - Partial edge data to merge
   * @returns {Promise<EdgeData|null>}
   */
  static async update(edgeId, updates) {
    const existing = this.#edges.get(edgeId);
    if (!existing) return null;

    const updated = foundry.utils.mergeObject(existing, updates, { inplace: false });
    this.#edges.set(edgeId, updated);
    await this.#persist();

    return updated;
  }

  /**
   * Delete an edge by ID.
   * @param {string} edgeId
   * @returns {Promise<boolean>}
   */
  static async delete(edgeId) {
    if (!this.#edges.has(edgeId)) return false;

    this.#edges.delete(edgeId);
    await this.#persist();

    // Emit socket event for real-time sync
    this.#emitSocket("edgeDelete", { edgeId });

    console.log(`${MODULE_ID} | Edge deleted: ${edgeId}`);
    return true;
  }

  /**
   * Remove all edges referencing a specific node (e.g., when removing a node from the board).
   * @param {string} nodeId
   * @returns {Promise<number>} Number of edges removed
   */
  static async deleteEdgesForNode(nodeId) {
    const toRemove = this.getEdgesForNode(nodeId);
    for (const edge of toRemove) {
      this.#edges.delete(edge.id);
    }
    if (toRemove.length > 0) {
      await this.#persist();
    }
    return toRemove.length;
  }

  /**
   * Bulk-update affinity weights for all edges. Called after affinity recalculation.
   * @param {Map<string, number>} weightMap - Map of edgeId -> new affinityWeight
   * @returns {Promise<void>}
   */
  static async updateAffinityWeights(weightMap) {
    let modified = false;
    for (const [edgeId, weight] of weightMap.entries()) {
      const edge = this.#edges.get(edgeId);
      if (edge && edge.affinityWeight !== weight) {
        edge.affinityWeight = weight;
        modified = true;
      }
    }
    if (modified) await this.#persist();
  }

  /* -------------------------------------------- */
  /*  Graph Query Utilities                       */
  /* -------------------------------------------- */

  /**
   * Get the set of all unique node IDs referenced across all edges.
   * @returns {Set<string>}
   */
  static getConnectedNodeIds() {
    const ids = new Set();
    for (const edge of this.#edges.values()) {
      ids.add(edge.source);
      ids.add(edge.target);
    }
    return ids;
  }

  /**
   * Build an adjacency list representation of the graph.
   * @returns {Map<string, string[]>} nodeId -> array of connected nodeIds
   */
  static getAdjacencyList() {
    const adj = new Map();
    for (const edge of this.#edges.values()) {
      if (!adj.has(edge.source)) adj.set(edge.source, []);
      if (!adj.has(edge.target)) adj.set(edge.target, []);
      adj.get(edge.source).push(edge.target);
      adj.get(edge.target).push(edge.source);
    }
    return adj;
  }

  /**
   * Get the degree (number of connections) for a specific node.
   * @param {string} nodeId
   * @returns {number}
   */
  static getDegree(nodeId) {
    return this.getEdgesForNode(nodeId).length;
  }

  /* -------------------------------------------- */
  /*  Internal Persistence                        */
  /* -------------------------------------------- */

  /**
   * Persist the current in-memory edge state to the world setting.
   * @returns {Promise<void>}
   */
  static async #persist() {
    const serialized = { edges: this.getAll() };
    await game.settings.set(MODULE_ID, "edgeRegistry", serialized);
  }

  /**
   * Emit a socket event to other connected clients.
   * @param {string} action
   * @param {object} payload
   */
  static #emitSocket(action, payload) {
    game.socket.emit(`module.${MODULE_ID}`, { action, ...payload });
  }

  /* -------------------------------------------- */
  /*  Reset (GM utility)                          */
  /* -------------------------------------------- */

  /**
   * Clear the entire edge registry. GM-only operation.
   * @returns {Promise<void>}
   */
  static async reset() {
    if (!game.user.isGM) {
      ui.notifications.warn("Only the GM can reset the edge registry.");
      return;
    }
    this.#edges.clear();
    await this.#persist();
    console.log(`${MODULE_ID} | EdgeRegistry reset`);
  }
}

/* -------------------------------------------- */
/*  Type Definitions (JSDoc)                     */
/* -------------------------------------------- */

/**
 * @typedef {object} EdgeData
 * @property {string} id - Unique edge identifier
 * @property {string} source - Source JournalEntry document ID
 * @property {string} target - Target JournalEntry document ID
 * @property {string} label - User-defined relationship label
 * @property {number} affinityWeight - Computed affinity score (0.0 - 1.0)
 * @property {EdgeStyle} style - Visual style configuration
 */

/**
 * @typedef {object} EdgeStyle
 * @property {string} color - Hex color string for the edge line
 * @property {boolean} dash - Whether the line is dashed
 */
