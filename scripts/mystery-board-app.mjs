/**
 * GUMSHOE Mystery Board - Main Application (ApplicationV2)
 * Fullscreen overlay managing the interactive mystery board canvas and node elements.
 */

import { EdgeRegistry } from "./edge-registry.mjs";
import { CanvasRenderer } from "./canvas-renderer.mjs";
import { ForceLayoutEngine } from "./force-layout-engine.mjs";
import { AffinityEngine } from "./affinity-engine.mjs";
import { EdgeLabelDialog } from "./edge-label-dialog.mjs";

const MODULE_ID = "gumshoe-mystery-board";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class MysteryBoardApp extends HandlebarsApplicationMixin(ApplicationV2) {

  /* -------------------------------------------- */
  /*  Static Configuration                        */
  /* -------------------------------------------- */

  static DEFAULT_OPTIONS = {
    id: "mystery-board",
    classes: ["gumshoe-mystery-board"],
    tag: "div",
    window: {
      title: "GUMSHOE_MYSTERY_BOARD.Title",
      icon: "fas fa-project-diagram",
      resizable: true,
      minimizable: true
    },
    position: {
      width: "100%",
      height: "100%",
      top: 0,
      left: 0
    },
    actions: {
      addNode: MysteryBoardApp.#onAddNode,
      toggleForce: MysteryBoardApp.#onToggleForce,
      resetLayout: MysteryBoardApp.#onResetLayout
    }
  };

  static PARTS = {
    board: {
      template: "modules/gumshoe-mystery-board/templates/mystery-board.hbs"
    }
  };

  /* -------------------------------------------- */
  /*  Instance Properties                         */
  /* -------------------------------------------- */

  /** @type {CanvasRenderer|null} */
  #canvasRenderer = null;

  /** @type {ForceLayoutEngine|null} */
  #forceEngine = null;

  /** @type {Map<string, NodeState>} */
  #nodes = new Map();

  /** @type {string|null} - Node ID currently being dragged */
  #dragTarget = null;

  /** @type {{x: number, y: number}|null} */
  #dragOffset = null;

  /** @type {string|null} - Source node ID for edge creation */
  #edgeDrawSource = null;

  /** @type {{x: number, y: number}|null} - Current cursor position during edge drawing */
  #edgeDrawCursor = null;

  /** @type {number|null} - requestAnimationFrame handle */
  #animationFrame = null;

  /** @type {boolean} */
  #forceEnabled = true;

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  /** @override */
  async _prepareContext(options) {
    const theme = game.settings.get(MODULE_ID, "boardTheme");
    return {
      theme,
      isGM: game.user.isGM
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);

    const container = this.element;
    const canvas = container.querySelector("#mystery-board-canvas");
    const nodeLayer = container.querySelector("#mystery-board-nodes");

    // Initialize canvas renderer
    this.#canvasRenderer = new CanvasRenderer(canvas);

    // Initialize force engine
    this.#forceEnabled = game.settings.get(MODULE_ID, "enableForceLayout");
    this.#forceEngine = new ForceLayoutEngine();

    // Load existing nodes from flags
    this.#loadNodes();

    // Render existing nodes as DOM elements
    this.#renderNodeElements(nodeLayer);

    // Bind global interaction events
    this.#bindEvents(container, canvas, nodeLayer);

    // Start the render/physics loop
    this.#startLoop();
  }

  /** @override */
  _onClose(options) {
    super._onClose(options);
    this.#stopLoop();
  }

  /* -------------------------------------------- */
  /*  Node Management                             */
  /* -------------------------------------------- */

  /**
   * Load nodes from journal entries that carry the mystery board flag.
   */
  #loadNodes() {
    this.#nodes.clear();
    const boardMode = game.settings.get(MODULE_ID, "boardMode");

    if (boardMode === "private") {
      const privateLayout = game.settings.get(MODULE_ID, "privateBoardLayout");
      for (const nodeData of (privateLayout.nodes ?? [])) {
        this.#nodes.set(nodeData.id, nodeData);
      }
    } else {
      // Shared board: read coordinates from journal flags
      for (const journal of game.journal) {
        const flags = journal.getFlag(MODULE_ID, "isClueNode");
        if (flags) {
          const coords = journal.getFlag(MODULE_ID, "boardCoordinates") ?? { x: 0, y: 0 };
          const isPinned = journal.getFlag(MODULE_ID, "isPinned") ?? false;
          const visualStyle = journal.getFlag(MODULE_ID, "visualStyle") ?? "sticky-note";
          const investigativeTag = journal.getFlag(MODULE_ID, "investigativeTag") ?? "";
          this.#nodes.set(journal.id, {
            id: journal.id,
            name: journal.name,
            x: coords.x,
            y: coords.y,
            vx: 0,
            vy: 0,
            isPinned,
            visualStyle,
            investigativeTag
          });
        }
      }
    }
  }

  /**
   * Render all node DOM elements into the node layer.
   * @param {HTMLElement} nodeLayer
   */
  #renderNodeElements(nodeLayer) {
    nodeLayer.innerHTML = "";
    for (const [id, node] of this.#nodes) {
      const el = this.#createNodeElement(node);
      nodeLayer.appendChild(el);
    }
  }

  /**
   * Create a single node DOM element.
   * @param {NodeState} node
   * @returns {HTMLElement}
   */
  #createNodeElement(node) {
    const el = document.createElement("div");
    el.classList.add("mystery-node", `style-${node.visualStyle}`);
    if (node.isPinned) el.classList.add("pinned");
    el.dataset.nodeId = node.id;
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;

    // For photo-style nodes, attempt to display the journal's image page
    if (node.visualStyle === "photo") {
      const imageSrc = this.#getJournalImageSrc(node.id);
      if (imageSrc) {
        const img = document.createElement("img");
        img.classList.add("node-photo");
        img.src = imageSrc;
        img.alt = node.name;
        img.loading = "lazy";
        el.appendChild(img);
      }
    }

    // Node content
    const content = document.createElement("div");
    content.classList.add("node-content");
    content.textContent = node.name;
    el.appendChild(content);

    // Investigative tag badge
    if (node.investigativeTag) {
      const badge = document.createElement("span");
      badge.classList.add("node-tag");
      badge.textContent = node.investigativeTag;
      el.appendChild(badge);
    }

    // Yarn anchor (edge creation handle)
    const anchor = document.createElement("div");
    anchor.classList.add("yarn-anchor");
    anchor.dataset.nodeId = node.id;
    anchor.title = "Drag to connect";
    el.appendChild(anchor);

    return el;
  }

  /**
   * Extract the first image source from a JournalEntry's pages.
   * Looks for pages of type "image" and returns the src path.
   * @param {string} journalId
   * @returns {string|null}
   */
  #getJournalImageSrc(journalId) {
    const journal = game.journal.get(journalId);
    if (!journal?.pages?.size) return null;

    // Find the first image-type page
    for (const page of journal.pages) {
      if (page.type === "image") {
        // V14 stores image src at page.src or page.image.src
        if (page.src) return page.src;
        if (page.image?.src) return page.image.src;
      }
    }

    // Fallback: use the journal's own thumbnail/image if available
    if (journal.img && journal.img !== "icons/svg/book.svg") {
      return journal.img;
    }

    return null;
  }

  /**
   * Spawn a new node onto the board from a JournalEntry.
   * @param {JournalEntry} journal
   */
  async spawnNode(journal) {
    if (this.#nodes.has(journal.id)) return;

    // Calculate vacant cluster point
    const pos = this.#findVacantPosition();
    const visualStyle = journal.getFlag(MODULE_ID, "visualStyle") ?? "sticky-note";
    const investigativeTag = journal.getFlag(MODULE_ID, "investigativeTag") ?? "";

    const node = {
      id: journal.id,
      name: journal.name,
      x: pos.x,
      y: pos.y,
      vx: 0,
      vy: 0,
      isPinned: false,
      visualStyle,
      investigativeTag
    };

    this.#nodes.set(journal.id, node);

    // Persist coordinates to journal flags
    await journal.setFlag(MODULE_ID, "boardCoordinates", { x: pos.x, y: pos.y });

    // Add DOM element
    const nodeLayer = this.element?.querySelector("#mystery-board-nodes");
    if (nodeLayer) {
      const el = this.#createNodeElement(node);
      nodeLayer.appendChild(el);
    }

    // Recalculate affinities for new connections
    AffinityEngine.recalculateForNode(journal.id);

    // Emit socket for other clients
    game.socket.emit(`module.${MODULE_ID}`, {
      action: "nodeSpawn",
      journalId: journal.id
    });
  }

  /**
   * Find a vacant position on the board avoiding existing nodes.
   * @returns {{x: number, y: number}}
   */
  #findVacantPosition() {
    const margin = 200;
    const centerX = (this.element?.clientWidth ?? 1200) / 2;
    const centerY = (this.element?.clientHeight ?? 800) / 2;

    // Spiral outward from center to find an unoccupied spot
    let angle = 0;
    let radius = 100;
    for (let i = 0; i < 50; i++) {
      const x = centerX + Math.cos(angle) * radius;
      const y = centerY + Math.sin(angle) * radius;

      const tooClose = Array.from(this.#nodes.values()).some(
        (n) => Math.hypot(n.x - x, n.y - y) < margin
      );

      if (!tooClose) return { x, y };
      angle += 0.8;
      radius += 30;
    }
    return { x: centerX + Math.random() * 200, y: centerY + Math.random() * 200 };
  }

  /* -------------------------------------------- */
  /*  Event Binding                               */
  /* -------------------------------------------- */

  /**
   * Bind all mouse/pointer interaction events.
   * @param {HTMLElement} container
   * @param {HTMLCanvasElement} canvas
   * @param {HTMLElement} nodeLayer
   */
  #bindEvents(container, canvas, nodeLayer) {
    // Node dragging
    nodeLayer.addEventListener("pointerdown", (e) => this.#onNodePointerDown(e));
    container.addEventListener("pointermove", (e) => this.#onPointerMove(e));
    container.addEventListener("pointerup", (e) => this.#onPointerUp(e));

    // Yarn anchor edge creation
    nodeLayer.addEventListener("pointerdown", (e) => this.#onAnchorPointerDown(e));

    // Context menu on nodes
    nodeLayer.addEventListener("contextmenu", (e) => this.#onNodeContextMenu(e));

    // Double-click to open journal
    nodeLayer.addEventListener("dblclick", (e) => this.#onNodeDoubleClick(e));

    // Edge interaction: right-click on canvas to edit/delete edges
    container.addEventListener("contextmenu", (e) => this.#onCanvasContextMenu(e));

    // Resize observer for canvas
    const resizeObserver = new ResizeObserver(() => {
      this.#canvasRenderer?.resize(container.clientWidth, container.clientHeight);
    });
    resizeObserver.observe(container);
  }

  /* -------------------------------------------- */
  /*  Node Dragging                               */
  /* -------------------------------------------- */

  #onNodePointerDown(e) {
    const nodeEl = e.target.closest(".mystery-node");
    if (!nodeEl || e.target.classList.contains("yarn-anchor")) return;

    const nodeId = nodeEl.dataset.nodeId;
    const node = this.#nodes.get(nodeId);
    if (!node) return;

    this.#dragTarget = nodeId;
    this.#dragOffset = {
      x: e.clientX - node.x,
      y: e.clientY - node.y
    };

    nodeEl.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  #onPointerMove(e) {
    // Handle node dragging
    if (this.#dragTarget) {
      const node = this.#nodes.get(this.#dragTarget);
      if (node) {
        node.x = e.clientX - this.#dragOffset.x;
        node.y = e.clientY - this.#dragOffset.y;
        node.vx = 0;
        node.vy = 0;
        this.#updateNodePosition(this.#dragTarget);
      }
    }

    // Handle edge drawing rubber-band
    if (this.#edgeDrawSource) {
      this.#edgeDrawCursor = { x: e.clientX, y: e.clientY };
    }
  }

  async #onPointerUp(e) {
    // Finalize node drag
    if (this.#dragTarget) {
      const node = this.#nodes.get(this.#dragTarget);
      if (node) {
        await this.#persistNodePosition(this.#dragTarget, node.x, node.y);

        // Broadcast position to other clients
        game.socket.emit(`module.${MODULE_ID}`, {
          action: "nodeMove",
          nodeId: this.#dragTarget,
          x: node.x,
          y: node.y
        });
      }
      this.#dragTarget = null;
      this.#dragOffset = null;
    }

    // Finalize edge drawing
    if (this.#edgeDrawSource) {
      const targetEl = document.elementFromPoint(e.clientX, e.clientY)?.closest(".mystery-node");
      const targetId = targetEl?.dataset?.nodeId;

      if (targetId && targetId !== this.#edgeDrawSource) {
        // Valid drop target - show edge label dialog
        const sourceNode = this.#nodes.get(this.#edgeDrawSource);
        const targetNode = this.#nodes.get(targetId);
        EdgeLabelDialog.prompt(sourceNode, targetNode);
      }

      this.#edgeDrawSource = null;
      this.#edgeDrawCursor = null;
    }
  }

  /* -------------------------------------------- */
  /*  Yarn Anchor (Edge Creation)                 */
  /* -------------------------------------------- */

  #onAnchorPointerDown(e) {
    if (!e.target.classList.contains("yarn-anchor")) return;
    const nodeId = e.target.dataset.nodeId;
    if (!nodeId) return;

    this.#edgeDrawSource = nodeId;
    this.#edgeDrawCursor = { x: e.clientX, y: e.clientY };
    e.preventDefault();
    e.stopPropagation();
  }

  /* -------------------------------------------- */
  /*  Context Menu                                */
  /* -------------------------------------------- */

  #onNodeContextMenu(e) {
    const nodeEl = e.target.closest(".mystery-node");
    if (!nodeEl) return;
    e.preventDefault();
    e.stopPropagation();

    const nodeId = nodeEl.dataset.nodeId;
    const node = this.#nodes.get(nodeId);
    if (!node) return;

    // Remove any existing context menu
    this.element?.querySelector(".mystery-context-menu")?.remove();

    // Build context menu
    const menu = document.createElement("div");
    menu.classList.add("mystery-context-menu");
    menu.style.left = `${e.clientX}px`;
    menu.style.top = `${e.clientY}px`;

    const items = [];

    // Only show pin/unpin when force layout is active
    if (game.settings.get(MODULE_ID, "enableForceLayout")) {
      items.push({
        label: node.isPinned ? "Unpin Node" : "Pin Node",
        icon: node.isPinned ? "fas fa-thumbtack" : "fas fa-map-pin",
        action: () => this.#togglePin(nodeId)
      });
    }

    items.push({
      label: "Remove from Board",
      icon: "fas fa-trash",
      action: () => this.#removeNode(nodeId)
    });

    if (game.settings.get(MODULE_ID, "boardMode") === "private") {
      items.push({
        label: "Push to Shared Board",
        icon: "fas fa-share",
        action: () => this.#pushNodeToShared(nodeId)
      });
    }

    for (const item of items) {
      const btn = document.createElement("button");
      btn.classList.add("mystery-context-item");
      btn.innerHTML = `<i class="${item.icon}"></i> ${item.label}`;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        menu.remove();
        item.action();
      });
      menu.appendChild(btn);
    }

    this.element.appendChild(menu);

    // Close menu on any outside click
    const closeHandler = (ev) => {
      if (!menu.contains(ev.target)) {
        menu.remove();
        document.removeEventListener("pointerdown", closeHandler);
      }
    };
    setTimeout(() => document.addEventListener("pointerdown", closeHandler), 0);
  }

  /* -------------------------------------------- */
  /*  Edge Context Menu (Edit / Delete)           */
  /* -------------------------------------------- */

  #onCanvasContextMenu(e) {
    // Only handle if the click is NOT on a node (nodes have their own context menu)
    if (e.target.closest(".mystery-node")) return;

    e.preventDefault();
    e.stopPropagation();

    // Hit-test against edges
    const edges = EdgeRegistry.getAll();
    const hitEdge = this.#canvasRenderer?.hitTestEdge(
      e.clientX, e.clientY, this.#nodes, edges
    );

    if (!hitEdge) return;

    // Remove any existing context menu
    this.element?.querySelector(".mystery-context-menu")?.remove();

    const sourceName = this.#nodes.get(hitEdge.source)?.name ?? "?";
    const targetName = this.#nodes.get(hitEdge.target)?.name ?? "?";

    const menu = document.createElement("div");
    menu.classList.add("mystery-context-menu");
    menu.style.left = `${e.clientX}px`;
    menu.style.top = `${e.clientY}px`;

    // Header showing which edge
    const header = document.createElement("div");
    header.classList.add("mystery-context-header");
    header.textContent = `${sourceName} → ${targetName}`;
    menu.appendChild(header);

    const items = [
      {
        label: "Edit Connection",
        icon: "fas fa-pen",
        action: () => this.#editEdge(hitEdge)
      },
      {
        label: "Delete Connection",
        icon: "fas fa-trash",
        action: () => this.#deleteEdge(hitEdge.id)
      }
    ];

    for (const item of items) {
      const btn = document.createElement("button");
      btn.classList.add("mystery-context-item");
      btn.innerHTML = `<i class="${item.icon}"></i> ${item.label}`;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        menu.remove();
        item.action();
      });
      menu.appendChild(btn);
    }

    this.element.appendChild(menu);

    const closeHandler = (ev) => {
      if (!menu.contains(ev.target)) {
        menu.remove();
        document.removeEventListener("pointerdown", closeHandler);
      }
    };
    setTimeout(() => document.addEventListener("pointerdown", closeHandler), 0);
  }

  async #editEdge(edge) {
    const content = `<form>
      <div class="form-group">
        <label>Relationship Label</label>
        <input type="text" name="label" value="${edge.label ?? ""}" autofocus />
      </div>
      <div class="form-group">
        <label>Line Color</label>
        <input type="color" name="color" value="${edge.style?.color ?? "#dc143c"}" />
      </div>
      <div class="form-group" style="display:flex;align-items:center;gap:8px;">
        <input type="checkbox" name="dash" ${edge.style?.dash ? "checked" : ""} />
        <label>Dashed Line</label>
      </div>
    </form>`;

    const result = await Dialog.prompt({
      title: "Edit Connection",
      content,
      callback: (html) => {
        const form = html[0].querySelector("form");
        return {
          label: form.label.value.trim(),
          color: form.color.value,
          dash: form.dash.checked
        };
      }
    });

    if (!result) return;

    await EdgeRegistry.update(edge.id, {
      label: result.label,
      style: { color: result.color, dash: result.dash }
    });
  }

  async #deleteEdge(edgeId) {
    await EdgeRegistry.delete(edgeId);
    ui.notifications.info("Connection removed.");
  }

  /* -------------------------------------------- */
  /*  Node Double-Click (Open Journal)            */
  /* -------------------------------------------- */

  #onNodeDoubleClick(e) {
    const nodeEl = e.target.closest(".mystery-node");
    if (!nodeEl) return;
    const nodeId = nodeEl.dataset.nodeId;
    const journal = game.journal.get(nodeId);
    if (journal) journal.sheet.render(true);
  }

  /* -------------------------------------------- */
  /*  Node Operations                             */
  /* -------------------------------------------- */

  async #togglePin(nodeId) {
    const node = this.#nodes.get(nodeId);
    if (!node) return;
    node.isPinned = !node.isPinned;

    const journal = game.journal.get(nodeId);
    if (journal) {
      await journal.setFlag(MODULE_ID, "isPinned", node.isPinned);
    }

    const el = this.element?.querySelector(`[data-node-id="${nodeId}"]`);
    if (el) el.classList.toggle("pinned", node.isPinned);
  }

  async #removeNode(nodeId) {
    this.#nodes.delete(nodeId);
    await EdgeRegistry.deleteEdgesForNode(nodeId);

    const journal = game.journal.get(nodeId);
    if (journal) {
      await journal.unsetFlag(MODULE_ID, "isClueNode");
      await journal.unsetFlag(MODULE_ID, "boardCoordinates");
    }

    const el = this.element?.querySelector(`[data-node-id="${nodeId}"]`);
    if (el) el.remove();
  }

  #pushNodeToShared(nodeId) {
    const node = this.#nodes.get(nodeId);
    if (!node) return;
    game.socket.emit(`module.${MODULE_ID}`, {
      action: "pushToShared",
      nodeData: { ...node }
    });
  }

  /* -------------------------------------------- */
  /*  Remote Event Handlers                       */
  /* -------------------------------------------- */

  handleRemoteNodeMove(nodeId, x, y) {
    const node = this.#nodes.get(nodeId);
    if (!node) return;
    node.x = x;
    node.y = y;
    this.#updateNodePosition(nodeId);
  }

  handleRemoteEdgeCreate(edge) {
    // Edge already in registry via setting sync; just trigger re-render
    this.#canvasRenderer?.requestRedraw();
  }

  handleRemoteEdgeDelete(edgeId) {
    this.#canvasRenderer?.requestRedraw();
  }

  async handleRemoteNodeSpawn(journalId) {
    const journal = game.journal.get(journalId);
    if (journal) await this.spawnNode(journal);
  }

  handlePushToShared(nodeData) {
    if (this.#nodes.has(nodeData.id)) return;
    this.#nodes.set(nodeData.id, nodeData);
    const nodeLayer = this.element?.querySelector("#mystery-board-nodes");
    if (nodeLayer) {
      const el = this.#createNodeElement(nodeData);
      nodeLayer.appendChild(el);
    }
  }

  /* -------------------------------------------- */
  /*  Position Persistence                        */
  /* -------------------------------------------- */

  #updateNodePosition(nodeId) {
    const node = this.#nodes.get(nodeId);
    if (!node) return;
    const el = this.element?.querySelector(`[data-node-id="${nodeId}"]`);
    if (el) {
      el.style.left = `${node.x}px`;
      el.style.top = `${node.y}px`;
    }
  }

  async #persistNodePosition(nodeId, x, y) {
    const boardMode = game.settings.get(MODULE_ID, "boardMode");
    if (boardMode === "private") {
      // Save to client-scoped setting
      const layout = game.settings.get(MODULE_ID, "privateBoardLayout");
      const existing = layout.nodes.find((n) => n.id === nodeId);
      if (existing) {
        existing.x = x;
        existing.y = y;
      } else {
        const node = this.#nodes.get(nodeId);
        if (node) layout.nodes.push({ ...node });
      }
      await game.settings.set(MODULE_ID, "privateBoardLayout", layout);
    } else {
      // Save to journal flags
      const journal = game.journal.get(nodeId);
      if (journal) {
        await journal.setFlag(MODULE_ID, "boardCoordinates", { x, y });
      }
    }
  }

  /* -------------------------------------------- */
  /*  Render / Physics Loop                       */
  /* -------------------------------------------- */

  #startLoop() {
    const loop = () => {
      this.#tick();
      this.#animationFrame = requestAnimationFrame(loop);
    };
    this.#animationFrame = requestAnimationFrame(loop);
  }

  #stopLoop() {
    if (this.#animationFrame !== null) {
      cancelAnimationFrame(this.#animationFrame);
      this.#animationFrame = null;
    }
  }

  /**
   * Single frame tick: run physics step then redraw canvas.
   */
  #tick() {
    // Run force-directed layout if enabled
    if (this.#forceEnabled && this.#nodes.size > 1) {
      const edges = EdgeRegistry.getAll();
      const preventSpoilers = game.settings.get(MODULE_ID, "preventPhysicsSpoilers");
      this.#forceEngine.step(this.#nodes, edges, { preventSpoilers });

      // Update DOM positions for moved nodes
      for (const [id, node] of this.#nodes) {
        if (!node.isPinned && (Math.abs(node.vx) > 0.01 || Math.abs(node.vy) > 0.01)) {
          this.#updateNodePosition(id);
        }
      }
    }

    // Render edges on canvas
    const renderWeights = game.settings.get(MODULE_ID, "renderAffinityWeights");
    this.#canvasRenderer?.render(this.#nodes, EdgeRegistry.getAll(), {
      renderAffinityWeights: renderWeights,
      rubberBand: this.#edgeDrawSource
        ? { source: this.#nodes.get(this.#edgeDrawSource), cursor: this.#edgeDrawCursor }
        : null
    });

    // Update edge midpoint markers
    this.#updateEdgeMarkers(EdgeRegistry.getAll());
  }

  /* -------------------------------------------- */
  /*  Edge Midpoint Markers                       */
  /* -------------------------------------------- */

  /**
   * Create or update small clickable markers at the midpoint of each edge.
   * @param {EdgeData[]} edges
   */
  #updateEdgeMarkers(edges) {
    let markerLayer = this.element?.querySelector("#mystery-board-edge-markers");
    if (!markerLayer) {
      markerLayer = document.createElement("div");
      markerLayer.id = "mystery-board-edge-markers";
      this.element?.querySelector(".mystery-board-container")?.appendChild(markerLayer);
    }

    // Build a set of current edge IDs
    const activeIds = new Set(edges.map((e) => e.id));

    // Remove stale markers
    for (const existing of markerLayer.querySelectorAll(".edge-marker")) {
      if (!activeIds.has(existing.dataset.edgeId)) {
        existing.remove();
      }
    }

    // Create or update markers
    for (const edge of edges) {
      const sourceNode = this.#nodes.get(edge.source);
      const targetNode = this.#nodes.get(edge.target);
      if (!sourceNode || !targetNode) continue;

      const sx = sourceNode.x + 75;
      const sy = sourceNode.y + 30;
      const tx = targetNode.x + 75;
      const ty = targetNode.y + 30;
      const midX = (sx + tx) / 2;
      const midY = (sy + ty) / 2;

      let marker = markerLayer.querySelector(`[data-edge-id="${edge.id}"]`);
      if (!marker) {
        marker = document.createElement("div");
        marker.classList.add("edge-marker");
        marker.dataset.edgeId = edge.id;
        marker.title = edge.label || "Connection";
        marker.addEventListener("click", (e) => {
          e.stopPropagation();
          this.#showEdgeContextMenuAt(edge, e.clientX, e.clientY);
        });
        marker.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.#showEdgeContextMenuAt(edge, e.clientX, e.clientY);
        });
        markerLayer.appendChild(marker);
      }

      marker.style.left = `${midX - 8}px`;
      marker.style.top = `${midY - 8}px`;
      marker.title = edge.label || "Connection";
    }
  }

  /**
   * Show the edge edit/delete context menu at a given position.
   * @param {EdgeData} edge
   * @param {number} x
   * @param {number} y
   */
  #showEdgeContextMenuAt(edge, x, y) {
    // Remove any existing context menu
    this.element?.querySelector(".mystery-context-menu")?.remove();

    const sourceName = this.#nodes.get(edge.source)?.name ?? "?";
    const targetName = this.#nodes.get(edge.target)?.name ?? "?";

    const menu = document.createElement("div");
    menu.classList.add("mystery-context-menu");
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;

    const header = document.createElement("div");
    header.classList.add("mystery-context-header");
    header.textContent = `${sourceName} → ${targetName}`;
    menu.appendChild(header);

    const items = [
      {
        label: "Edit Connection",
        icon: "fas fa-pen",
        action: () => this.#editEdge(edge)
      },
      {
        label: "Delete Connection",
        icon: "fas fa-trash",
        action: () => this.#deleteEdge(edge.id)
      }
    ];

    for (const item of items) {
      const btn = document.createElement("button");
      btn.classList.add("mystery-context-item");
      btn.innerHTML = `<i class="${item.icon}"></i> ${item.label}`;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        menu.remove();
        item.action();
      });
      menu.appendChild(btn);
    }

    this.element.appendChild(menu);

    const closeHandler = (ev) => {
      if (!menu.contains(ev.target)) {
        menu.remove();
        document.removeEventListener("pointerdown", closeHandler);
      }
    };
    setTimeout(() => document.addEventListener("pointerdown", closeHandler), 0);
  }

  /* -------------------------------------------- */
  /*  Action Handlers                             */
  /* -------------------------------------------- */

  static async #onAddNode() {
    // Open a journal entry picker dialog
    const journals = game.journal.filter(
      (j) => !j.getFlag(MODULE_ID, "isClueNode")
    );

    if (journals.length === 0) {
      ui.notifications.info("No available journal entries to add.");
      return;
    }

    const content = `<form>
      <div class="form-group">
        <label>Journal Entry</label>
        <select name="journalId">
          ${journals.map((j) => `<option value="${j.id}">${j.name}</option>`).join("")}
        </select>
      </div>
      <div class="form-group">
        <label>Visual Style</label>
        <select name="visualStyle">
          <option value="sticky-note">Sticky Note</option>
          <option value="photo">Photo</option>
          <option value="document">Document</option>
        </select>
      </div>
      <div class="form-group">
        <label>Investigative Ability</label>
        <input type="text" name="investigativeTag" placeholder="e.g. Forensic Accounting" />
      </div>
    </form>`;

    const result = await Dialog.prompt({
      title: "Add Clue Node",
      content,
      callback: (html) => {
        const form = html[0].querySelector("form");
        return {
          journalId: form.journalId.value,
          visualStyle: form.visualStyle.value,
          investigativeTag: form.investigativeTag.value
        };
      }
    });

    if (!result) return;

    const journal = game.journal.get(result.journalId);
    if (!journal) return;

    // Set flags on journal
    await journal.setFlag(MODULE_ID, "isClueNode", true);
    await journal.setFlag(MODULE_ID, "visualStyle", result.visualStyle);
    await journal.setFlag(MODULE_ID, "investigativeTag", result.investigativeTag);
  }

  static #onToggleForce() {
    const app = Object.values(ui.windows).find((w) => w.id === "mystery-board");
    if (app instanceof MysteryBoardApp) {
      app.#forceEnabled = !app.#forceEnabled;
      ui.notifications.info(
        `Force layout ${app.#forceEnabled ? "enabled" : "disabled"}`
      );
    }
  }

  static #onResetLayout() {
    const app = Object.values(ui.windows).find((w) => w.id === "mystery-board");
    if (app instanceof MysteryBoardApp) {
      // Reset all node positions to a radial spread
      const centerX = (app.element?.clientWidth ?? 1200) / 2;
      const centerY = (app.element?.clientHeight ?? 800) / 2;
      const count = app.#nodes.size;
      let i = 0;
      for (const [id, node] of app.#nodes) {
        const angle = (2 * Math.PI * i) / count;
        node.x = centerX + Math.cos(angle) * 250;
        node.y = centerY + Math.sin(angle) * 250;
        node.vx = 0;
        node.vy = 0;
        app.#updateNodePosition(id);
        i++;
      }
    }
  }
}

/* -------------------------------------------- */
/*  Type Definitions                            */
/* -------------------------------------------- */

/**
 * @typedef {object} NodeState
 * @property {string} id - JournalEntry document ID
 * @property {string} name - Display name
 * @property {number} x - Board X coordinate
 * @property {number} y - Board Y coordinate
 * @property {number} vx - Velocity X (for physics)
 * @property {number} vy - Velocity Y (for physics)
 * @property {boolean} isPinned - Whether the node is pinned in place
 * @property {string} visualStyle - Visual style key
 * @property {string} investigativeTag - GUMSHOE Investigative Ability
 */
