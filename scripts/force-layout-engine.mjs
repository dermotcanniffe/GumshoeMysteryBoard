/**
 * GUMSHOE Mystery Board - Force-Directed Layout Engine
 * Implements a Spring-Embedder (Fruchterman-Reingold style) graph layout algorithm.
 *
 * Forces:
 *  - Coulomb Repulsion: All nodes repel each other (inverse square law)
 *  - Hooke Attraction: Connected nodes attract via spring force scaled by affinityWeight
 *  - Center Gravity: Gentle pull toward canvas center to prevent drift
 *  - Damping: Velocity decay to allow the system to reach equilibrium
 *
 * Spoiler Prevention:
 *  When `preventSpoilers` is enabled, edges connecting to nodes not visible to the
 *  current user exert zero force, preventing positional inference of hidden connections.
 */

export class ForceLayoutEngine {

  /* -------------------------------------------- */
  /*  Configuration Constants                     */
  /* -------------------------------------------- */

  /** Repulsive force constant (Coulomb) */
  static REPULSION_STRENGTH = 8000;

  /** Attractive spring constant (Hooke) */
  static ATTRACTION_STRENGTH = 0.005;

  /** Base spring rest length (pixels) */
  static REST_LENGTH = 200;

  /** Center gravity strength */
  static GRAVITY_STRENGTH = 0.0002;

  /** Velocity damping factor per tick (0-1, lower = more damping) */
  static DAMPING = 0.85;

  /** Maximum velocity magnitude per tick */
  static MAX_VELOCITY = 15;

  /** Minimum displacement threshold to consider the system "settled" */
  static SETTLE_THRESHOLD = 0.1;

  /** Temperature decay - reduces force over time to help convergence */
  static COOLING_FACTOR = 0.998;

  /* -------------------------------------------- */
  /*  Instance State                              */
  /* -------------------------------------------- */

  /** @type {number} Current simulation temperature (starts at 1.0, decays) */
  #temperature = 1.0;

  /** @type {boolean} Whether the system has settled */
  #settled = false;

  /* -------------------------------------------- */
  /*  Public API                                  */
  /* -------------------------------------------- */

  /**
   * Whether the simulation has reached equilibrium.
   * @returns {boolean}
   */
  get isSettled() {
    return this.#settled;
  }

  /**
   * Reset the simulation temperature (e.g., when a new node is added).
   */
  reheat() {
    this.#temperature = 1.0;
    this.#settled = false;
  }

  /**
   * Execute a single simulation step, updating node velocities and positions.
   * @param {Map<string, NodeState>} nodes - Mutable node state map
   * @param {EdgeData[]} edges - Current edge list
   * @param {ForceOptions} options - Configuration for this step
   */
  step(nodes, edges, options = {}) {
    if (this.#settled || nodes.size < 2) return;

    const preventSpoilers = options.preventSpoilers ?? false;
    const centerX = options.centerX ?? 600;
    const centerY = options.centerY ?? 400;

    const nodeArray = Array.from(nodes.values());

    // Reset force accumulators
    for (const node of nodeArray) {
      node._fx = 0;
      node._fy = 0;
    }

    // 1. Coulomb Repulsion (all pairs)
    this.#applyRepulsion(nodeArray);

    // 2. Hooke Attraction (connected pairs via edges)
    this.#applyAttraction(nodeArray, edges, nodes, preventSpoilers);

    // 3. Center Gravity
    this.#applyGravity(nodeArray, centerX, centerY);

    // 4. Integrate forces into velocity and position
    const maxDisplacement = this.#integrate(nodeArray);

    // 5. Cool the system
    this.#temperature *= ForceLayoutEngine.COOLING_FACTOR;

    // 6. Check for equilibrium
    if (maxDisplacement < ForceLayoutEngine.SETTLE_THRESHOLD && this.#temperature < 0.01) {
      this.#settled = true;
    }
  }

  /* -------------------------------------------- */
  /*  Force Calculations                          */
  /* -------------------------------------------- */

  /**
   * Apply Coulomb repulsive forces between all node pairs.
   * F_repulse = REPULSION_STRENGTH / d^2 (directed away from each other)
   * @param {NodeState[]} nodes
   */
  #applyRepulsion(nodes) {
    const k = ForceLayoutEngine.REPULSION_STRENGTH * this.#temperature;

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];

        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distSq = dx * dx + dy * dy;

        // Prevent division by zero / extreme forces at very close range
        if (distSq < 1) distSq = 1;
        const dist = Math.sqrt(distSq);

        // Repulsive force magnitude (inverse square)
        const force = k / distSq;

        // Normalized direction
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        // Apply equal and opposite
        a._fx -= fx;
        a._fy -= fy;
        b._fx += fx;
        b._fy += fy;
      }
    }
  }

  /**
   * Apply Hooke spring attractive forces along edges.
   * F_attract = ATTRACTION_STRENGTH * (distance - restLength) * affinityWeight
   * @param {NodeState[]} nodeArray
   * @param {EdgeData[]} edges
   * @param {Map<string, NodeState>} nodeMap
   * @param {boolean} preventSpoilers
   */
  #applyAttraction(nodeArray, edges, nodeMap, preventSpoilers) {
    const k = ForceLayoutEngine.ATTRACTION_STRENGTH;
    const restLen = ForceLayoutEngine.REST_LENGTH;

    for (const edge of edges) {
      const source = nodeMap.get(edge.source);
      const target = nodeMap.get(edge.target);

      // Skip if either node doesn't exist on the board
      if (!source || !target) continue;

      // Spoiler prevention: if either node is not visible to the current player,
      // zero out the attractive force so node positions don't leak hidden info
      if (preventSpoilers) {
        if (this.#isHiddenNode(edge.source) || this.#isHiddenNode(edge.target)) {
          continue;
        }
      }

      let dx = target.x - source.x;
      let dy = target.y - source.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 1) continue;

      // Spring displacement from rest length
      const displacement = dist - restLen;

      // Stiffen proportional to affinity weight (higher affinity = stronger pull)
      const weight = edge.affinityWeight ?? 0.5;
      const stiffness = k * (0.5 + weight * 1.5) * this.#temperature;

      const force = stiffness * displacement;

      // Normalized direction
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      source._fx += fx;
      source._fy += fy;
      target._fx -= fx;
      target._fy -= fy;
    }
  }

  /**
   * Apply a gentle gravitational pull toward the center of the viewport.
   * Prevents disconnected components from drifting off-screen.
   * @param {NodeState[]} nodes
   * @param {number} centerX
   * @param {number} centerY
   */
  #applyGravity(nodes, centerX, centerY) {
    const k = ForceLayoutEngine.GRAVITY_STRENGTH;

    for (const node of nodes) {
      const dx = centerX - node.x;
      const dy = centerY - node.y;
      node._fx += dx * k;
      node._fy += dy * k;
    }
  }

  /* -------------------------------------------- */
  /*  Integration                                 */
  /* -------------------------------------------- */

  /**
   * Integrate accumulated forces into velocity and position.
   * Applies damping and velocity capping.
   * @param {NodeState[]} nodes
   * @returns {number} Maximum displacement this tick (for convergence check)
   */
  #integrate(nodes) {
    const damping = ForceLayoutEngine.DAMPING;
    const maxV = ForceLayoutEngine.MAX_VELOCITY;
    let maxDisplacement = 0;

    for (const node of nodes) {
      // Pinned nodes don't move
      if (node.isPinned) {
        node.vx = 0;
        node.vy = 0;
        continue;
      }

      // Apply force to velocity
      node.vx = (node.vx + node._fx) * damping;
      node.vy = (node.vy + node._fy) * damping;

      // Cap velocity
      const speed = Math.hypot(node.vx, node.vy);
      if (speed > maxV) {
        node.vx = (node.vx / speed) * maxV;
        node.vy = (node.vy / speed) * maxV;
      }

      // Update position
      node.x += node.vx;
      node.y += node.vy;

      // Track max displacement
      const displacement = Math.hypot(node.vx, node.vy);
      if (displacement > maxDisplacement) {
        maxDisplacement = displacement;
      }
    }

    // Clean up temporary force accumulators
    for (const node of nodes) {
      delete node._fx;
      delete node._fy;
    }

    return maxDisplacement;
  }

  /* -------------------------------------------- */
  /*  Spoiler Prevention                          */
  /* -------------------------------------------- */

  /**
   * Check if a node (JournalEntry) is hidden from the current player.
   * A node is considered hidden if the player lacks Observer permission.
   * @param {string} nodeId - JournalEntry ID
   * @returns {boolean}
   */
  #isHiddenNode(nodeId) {
    // GM sees everything
    if (game.user.isGM) return false;

    const journal = game.journal.get(nodeId);
    if (!journal) return true;

    // Check if user has at least LIMITED permission (can see it exists)
    return !journal.testUserPermission(game.user, "LIMITED");
  }
}

/* -------------------------------------------- */
/*  Type Definitions                            */
/* -------------------------------------------- */

/**
 * @typedef {object} ForceOptions
 * @property {boolean} [preventSpoilers] - Whether to zero-out forces for hidden nodes
 * @property {number} [centerX] - Viewport center X for gravity
 * @property {number} [centerY] - Viewport center Y for gravity
 */

/**
 * @typedef {import('./mystery-board-app.mjs').NodeState} NodeState
 * @typedef {import('./edge-registry.mjs').EdgeData} EdgeData
 */
