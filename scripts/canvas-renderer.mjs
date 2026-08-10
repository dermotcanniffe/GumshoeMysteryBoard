/**
 * GUMSHOE Mystery Board - Canvas Renderer
 * Manages the HTML5 Canvas layer responsible for drawing edges (lines/connections)
 * between nodes, including the rubber-band preview during edge creation.
 */

export class CanvasRenderer {

  /** @type {HTMLCanvasElement} */
  #canvas;

  /** @type {CanvasRenderingContext2D} */
  #ctx;

  /** @type {boolean} */
  #needsRedraw = true;

  /* -------------------------------------------- */
  /*  Constructor                                 */
  /* -------------------------------------------- */

  /**
   * @param {HTMLCanvasElement} canvas - The canvas DOM element
   */
  constructor(canvas) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext("2d");
    this.resize(canvas.parentElement.clientWidth, canvas.parentElement.clientHeight);
  }

  /* -------------------------------------------- */
  /*  Public API                                  */
  /* -------------------------------------------- */

  /**
   * Resize the canvas to match the container dimensions.
   * @param {number} width
   * @param {number} height
   */
  resize(width, height) {
    const dpr = window.devicePixelRatio || 1;
    this.#canvas.width = width * dpr;
    this.#canvas.height = height * dpr;
    this.#canvas.style.width = `${width}px`;
    this.#canvas.style.height = `${height}px`;
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.#needsRedraw = true;
  }

  /**
   * Request a redraw on next frame.
   */
  requestRedraw() {
    this.#needsRedraw = true;
  }

  /**
   * Main render call invoked each animation frame.
   * @param {Map<string, NodeState>} nodes - Current node positions
   * @param {EdgeData[]} edges - All edges from the registry
   * @param {RenderOptions} options - Rendering configuration
   */
  render(nodes, edges, options = {}) {
    this.#clear();
    this.#renderEdges(nodes, edges, options);

    if (options.rubberBand) {
      this.#renderRubberBand(options.rubberBand);
    }
  }

  /* -------------------------------------------- */
  /*  Internal Rendering                          */
  /* -------------------------------------------- */

  /**
   * Clear the entire canvas.
   */
  #clear() {
    this.#ctx.clearRect(0, 0, this.#canvas.clientWidth, this.#canvas.clientHeight);
  }

  /**
   * Render all registered edges as lines between node centers.
   * @param {Map<string, NodeState>} nodes
   * @param {EdgeData[]} edges
   * @param {RenderOptions} options
   */
  #renderEdges(nodes, edges, options) {
    const ctx = this.#ctx;
    const renderWeights = options.renderAffinityWeights ?? false;

    for (const edge of edges) {
      const sourceNode = nodes.get(edge.source);
      const targetNode = nodes.get(edge.target);
      if (!sourceNode || !targetNode) continue;

      // Calculate node centers (offset by half the expected node width/height)
      const sx = sourceNode.x + 75; // half node width approx
      const sy = sourceNode.y + 30; // half node height approx
      const tx = targetNode.x + 75;
      const ty = targetNode.y + 30;

      // Determine line style based on affinity weight
      const baseWidth = 2;
      const weight = edge.affinityWeight ?? 0;
      const lineWidth = renderWeights ? baseWidth + (weight * 4) : baseWidth;
      const opacity = renderWeights ? 0.4 + (weight * 0.6) : 1.0;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sx, sy);

      // Draw a slight curve for visual interest (quadratic bezier)
      const midX = (sx + tx) / 2;
      const midY = (sy + ty) / 2;
      const dx = tx - sx;
      const dy = ty - sy;
      const dist = Math.hypot(dx, dy);
      // Perpendicular offset for curve (subtle)
      const curveOffset = Math.min(dist * 0.05, 20);
      const cpX = midX + (dy / dist) * curveOffset;
      const cpY = midY - (dx / dist) * curveOffset;

      ctx.quadraticCurveTo(cpX, cpY, tx, ty);

      // Apply style
      ctx.strokeStyle = this.#hexToRgba(edge.style?.color ?? "#dc143c", opacity);
      ctx.lineWidth = lineWidth;
      ctx.lineCap = "round";

      if (edge.style?.dash) {
        ctx.setLineDash([8, 6]);
      } else {
        ctx.setLineDash([]);
      }

      ctx.stroke();
      ctx.restore();

      // Draw edge label if present
      if (edge.label) {
        this.#renderEdgeLabel(ctx, edge.label, cpX, cpY, edge.style?.color ?? "#dc143c");
      }

      // Draw arrow indicator at target end
      this.#renderArrowHead(ctx, cpX, cpY, tx, ty, edge.style?.color ?? "#dc143c", opacity);
    }
  }

  /**
   * Render a text label at the midpoint of an edge.
   * @param {CanvasRenderingContext2D} ctx
   * @param {string} label
   * @param {number} x
   * @param {number} y
   * @param {string} color
   */
  #renderEdgeLabel(ctx, label, x, y, color) {
    ctx.save();
    ctx.font = "bold 13px 'Signika', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";

    // Background pill for readability
    const metrics = ctx.measureText(label);
    const padding = 6;
    const bgWidth = metrics.width + padding * 2;
    const bgHeight = 20;

    ctx.fillStyle = "rgba(0, 0, 0, 0.8)";
    ctx.beginPath();
    ctx.roundRect(x - bgWidth / 2, y - bgHeight - 2, bgWidth, bgHeight, 4);
    ctx.fill();

    // Label text - white for contrast on the dark pill
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, x, y - 5);
    ctx.restore();
  }

  /**
   * Render a small arrowhead at the end of an edge.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} fromX - Control point or midpoint X
   * @param {number} fromY - Control point or midpoint Y
   * @param {number} toX - Target node center X
   * @param {number} toY - Target node center Y
   * @param {string} color
   * @param {number} opacity
   */
  #renderArrowHead(ctx, fromX, fromY, toX, toY, color, opacity) {
    const headLength = 10;
    const angle = Math.atan2(toY - fromY, toX - fromX);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(toX, toY);
    ctx.lineTo(
      toX - headLength * Math.cos(angle - Math.PI / 6),
      toY - headLength * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      toX - headLength * Math.cos(angle + Math.PI / 6),
      toY - headLength * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fillStyle = this.#hexToRgba(color, opacity);
    ctx.fill();
    ctx.restore();
  }

  /**
   * Render the rubber-band line during edge creation drag.
   * @param {{source: NodeState, cursor: {x: number, y: number}}} rubberBand
   */
  #renderRubberBand(rubberBand) {
    const { source, cursor } = rubberBand;
    if (!source || !cursor) return;

    const ctx = this.#ctx;
    const sx = source.x + 75;
    const sy = source.y + 30;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(cursor.x, cursor.y);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.lineCap = "round";
    ctx.stroke();

    // Draw a small circle at cursor position
    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
    ctx.fill();

    ctx.restore();
  }

  /* -------------------------------------------- */
  /*  Utility Methods                             */
  /* -------------------------------------------- */

  /**
   * Hit-test a click position against all rendered edges.
   * Returns the edge closest to the click if within tolerance.
   * @param {number} clickX
   * @param {number} clickY
   * @param {Map<string, NodeState>} nodes
   * @param {EdgeData[]} edges
   * @param {number} [tolerance=15] - Distance in pixels to count as a hit
   * @returns {EdgeData|null}
   */
  hitTestEdge(clickX, clickY, nodes, edges, tolerance = 15) {
    let closest = null;
    let closestDist = tolerance;

    for (const edge of edges) {
      const sourceNode = nodes.get(edge.source);
      const targetNode = nodes.get(edge.target);
      if (!sourceNode || !targetNode) continue;

      const sx = sourceNode.x + 75;
      const sy = sourceNode.y + 30;
      const tx = targetNode.x + 75;
      const ty = targetNode.y + 30;

      // Check distance to the midpoint/control point area (where label sits)
      const midX = (sx + tx) / 2;
      const midY = (sy + ty) / 2;
      const dx = tx - sx;
      const dy = ty - sy;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) continue;
      const curveOffset = Math.min(dist * 0.05, 20);
      const cpX = midX + (dy / dist) * curveOffset;
      const cpY = midY - (dx / dist) * curveOffset;

      // Distance from click to midpoint
      const d = Math.hypot(clickX - cpX, clickY - cpY);
      if (d < closestDist) {
        closestDist = d;
        closest = edge;
      }

      // Also check distance to the line itself (point-to-segment)
      const lineDist = this.#pointToSegmentDist(clickX, clickY, sx, sy, tx, ty);
      if (lineDist < closestDist) {
        closestDist = lineDist;
        closest = edge;
      }
    }

    return closest;
  }

  /**
   * Compute the distance from a point to a line segment.
   * @param {number} px
   * @param {number} py
   * @param {number} ax
   * @param {number} ay
   * @param {number} bx
   * @param {number} by
   * @returns {number}
   */
  #pointToSegmentDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - ax, py - ay);

    let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));

    const projX = ax + t * dx;
    const projY = ay + t * dy;
    return Math.hypot(px - projX, py - projY);
  }

  /**
   * Convert a hex color string to an rgba string with given opacity.
   * @param {string} hex - e.g. "#dc143c"
   * @param {number} alpha - 0.0 to 1.0
   * @returns {string}
   */
  #hexToRgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
}

/* -------------------------------------------- */
/*  Type Definitions                            */
/* -------------------------------------------- */

/**
 * @typedef {object} RenderOptions
 * @property {boolean} [renderAffinityWeights] - Whether to scale line width/opacity by affinity
 * @property {{source: NodeState, cursor: {x: number, y: number}}|null} [rubberBand] - Active rubber-band state
 */

/**
 * @typedef {import('./mystery-board-app.mjs').NodeState} NodeState
 * @typedef {import('./edge-registry.mjs').EdgeData} EdgeData
 */
