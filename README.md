# GUMSHOE Mystery Board

A link chart / "crazy wall" investigation board for the [GUMSHOE system](https://github.com/lumphammer/gumshoe-fvtt) on Foundry VTT (V12–V14). Map connections between clues, suspects, locations, and events — then visualise the relationships your players uncover during play.

![Corkboard Background](docs/images/corkboard-background.png)

---

## Features

- **Interactive link chart** — drag and drop clue nodes, draw connections between them with labelled edges
- **Multiple node styles** — sticky notes, photos (with journal image thumbnails), and case file documents
- **Themed backgrounds** — corkboard, chalkboard (clean/used), whiteboard (clean/used)
- **Real-time multiplayer sync** — all connected players see node movements and new connections instantly via WebSocket
- **Edge editing** — click the midpoint marker on any connection to edit its label, colour, line style, or delete it
- **Shared and private boards** — choose a single shared investigation board or let each player build their own, with the option to push discoveries to the group
- **Experimental: force-directed layout** — automatic graph arrangement using spring physics, with spoiler prevention so hidden connections don't leak through node drift

---

## Installation

In Foundry VTT, go to **Add-on Modules → Install Module** and paste this manifest URL:

```
https://github.com/dermotcanniffe/GumshoeMysteryBoard/releases/latest/download/module.json
```

Then enable **GUMSHOE Mystery Board** in your world's Module Management.

---

## Getting Started

### Opening the Board

1. Select the **Journal Notes** tool group in the left sidebar (bookmark icon)
2. Click the **Mystery Board** button (graph/network icon) at the bottom of the tool list

![Opening the Board](docs/images/opening_the_board.png)

### Adding Nodes

Click **Add Node** in the toolbar and select a journal entry from your world. Choose a visual style:

| Style | Appearance |
|-------|-----------|
| **Sticky Note** | Colourful handwritten-style note with slight rotation |
| **Photo** | Polaroid-style frame displaying the journal's image page |
| **Document** | Monospace case file with header bar |

![Adding a Node](docs/images/add_a_node.gif)

### Node Styles

| Sticky Note | Photo | Document |
|:-----------:|:-----:|:--------:|
| ![Sticky Note](docs/images/Sticky_note_Node.png) | ![Photo](docs/images/Photo_Node.png) | ![Document](docs/images/Document_Node.png) |

### Creating Connections

1. Hover over a node — a red **yarn anchor** appears at the bottom-right
2. Click and drag from the anchor toward another node (a rubber-band line follows your cursor)
3. Release over the target node
4. A dialog prompts you to label the connection, pick a colour, and toggle dashed/solid
5. The edge appears on the board with a clickable midpoint marker

### Editing & Deleting Connections

Click (or right-click) the small circular marker at the midpoint of any edge. A menu offers:

- **Edit Connection** — change the label, colour, or line style
- **Delete Connection** — remove the edge entirely

### Node Context Menu

Right-click any node for options:

- **Remove from Board** — takes the node off the board (doesn't delete the journal entry)
- **Pin/Unpin Node** — locks position (only visible when experimental force layout is enabled)
- **Push to Shared Board** — broadcasts a private discovery to the group (private board mode only)

### Double-Click

Double-click any node to open its journal entry sheet.

---

## Themes

Change the board background in **Module Settings → Board Theme**.

| Corkboard | Chalkboard (Clean) | Chalkboard (Used) |
|:---------:|:------------------:|:-----------------:|
| ![Corkboard](docs/images/corkboard-background.png) | ![Chalkboard Clean](docs/images/clean-chalkboard-background.png) | ![Chalkboard Used](docs/images/used-chalkboard-background.png) |

| Whiteboard (Clean) | Whiteboard (Used) |
|:------------------:|:-----------------:|
| ![Whiteboard Clean](docs/images/clean-whiteboard-background.png) | ![Whiteboard Used](docs/images/used-whiteboard-background.png) |

---

## Settings

![Settings Panel](docs/images/Settings_Panel.png)

| Setting | Description |
|---------|-------------|
| **Board Mode** | Shared (one board for everyone) or Private (per-player boards with push-to-shared) |
| **Board Theme** | Background visual: corkboard, chalkboard clean/used, whiteboard clean/used |

### Experimental Features

![Experimental Features](docs/images/Experimental_Features.png)

These are accessed via the **Configure Experimental Features** button in Module Settings (GM only):

| Setting | Description |
|---------|-------------|
| **Enable Force-Directed Layout** | Automatic spring-physics positioning. Connected nodes attract, all nodes repel. |
| **Render Affinity Weights** | Edge thickness and opacity scale with computed similarity between connected clues. |
| **Prevent Physics Spoilers** | Masks force vectors to hidden/undiscovered nodes so players can't infer connections from node drift. |

![Force Directed Layout](docs/images/Force_directed_layout.gif)

---

## How It Works (Technical)

- **Node metadata** is stored as flags on standard `JournalEntry` documents — no custom document types, no data bloat
- **Edge data** (the connection registry) is stored in a single world-scoped setting as a flat array
- **Real-time sync** uses Foundry's built-in module socket for instant updates across clients
- **Rendering** uses a dual-layer approach: HTML5 Canvas for edge lines and an HTML DOM layer for interactive nodes
- **Force layout** implements a Fruchterman-Reingold spring-embedder with Coulomb repulsion, Hooke attraction (weighted by Jaccard similarity), center gravity, and velocity damping

---

## Compatibility

- **Foundry VTT:** V12 – V14
- **System:** [investigator](https://github.com/lumphammer/gumshoe-fvtt) (GUMSHOE)

---

## Attribution

Corkboard texture by [Flickr user 8078381@N03](https://www.flickr.com/photos/8078381@N03/2322844071/) — licensed under [CC BY-NC 2.0](https://creativecommons.org/licenses/by-nc/2.0/).

---

## License

See [LICENSE](LICENSE).
