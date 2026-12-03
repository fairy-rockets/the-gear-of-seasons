# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository overview

This repository is the application itself: a personal photo/moment blog ("the gear of seasons", served at hexe.net) with a TypeScript Fastify server and a WebGL TypeScript client. One server serves two sites, told apart by the Host header: **omote** (表), the public site that shows moments on a seasonal gear in WebGL, and **ura** (裏), the private editor ([Architecture](docs/ARCHITECTURE.md)).

Production runs it from `7io-org/compose`, whose `the-gear-of-seasons/` directory pulls this repository in as a git submodule (`src/the-gear-of-seasons/`) and deploys it. Getting an application change into production therefore takes a second PR there that bumps the submodule pointer, after the change is merged here.

## Workflow & hosting

This repository lives on a self-managed **Forgejo** instance at `code.ledyba.org` (remote `ssh://git@code.ledyba.org:2222/fairy-rockets/the-gear-of-seasons.git`). How a change gets in (worktree → branch → PR → Approve → merge → cleanup) is the **`dev-workflow`** skill; the `fgj` CLI that stands in for GitHub's `gh` is the **`fgj`** skill. Read both before touching the tree.

The default branch is **`main`**.

## Naming

In server/client TypeScript, fixed module constants and static class constants use `kXxx`; properties of constant objects use `camelCase`. Fixed constants include settings, lookup tables and rendering parameters, including values read from the environment. Computational intermediates such as `dirname`, local variables, instance fields and mutable state retain their existing naming, even when declared with `const`.

Preserve established acronym spellings such as `URL`, `ID` and `HTML`, and the capitalization of `YouTube`.

## Working in this repository

- Build, test and run on the development machine **rinn**, inside the containers of `compose.dev.yml` (`make dev-shell`, `make dev-test`), not with node, ffmpeg or ImageMagick on the host. Commands, running one spec file and the details of the development environment are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
- There is one development environment per machine: stop the main checkout's (`make dev-down`) before bringing one up in a worktree ([Development environment](docs/DEVELOPMENT.md#development-environment)).
- `make sync-from-prod` overwrites the development database every time: migrations or data added in development are gone ([Development environment](docs/DEVELOPMENT.md#development-environment)).
- omote is WebGL, so unit tests show nothing about how it looks: if you change how it looks, take a screenshot ([Screenshots](docs/DEVELOPMENT.md#screenshots)).
- Inside `Repo.transaction`, query through the repo passed to the callback; the outer repo runs outside the transaction ([Database](docs/ARCHITECTURE.md#database)).
- A change to measurements in omote follows the rules in [docs/ANALYTICS.md](docs/ANALYTICS.md). Never call `player.destroy()` on a YouTube player: it removes the iframe ([Events](docs/ANALYTICS.md#events)).

## Documentation

Read the document for the area before changing it:

| Document | Read it when |
| --- | --- |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | building, testing, running the development environment, syncing from production, taking screenshots |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | touching routes, the omote/ura split, the server's layers (Repo, Storage, Shelf), the database schema or transactions, or the gear's selection of moments |
| [docs/FML.md](docs/FML.md) | changing the markup of moment bodies |
| [docs/MEDIA.md](docs/MEDIA.md) | touching external videos (YouTube), capture timestamps, or image alt text and OGP image descriptions |
| [docs/URA.md](docs/URA.md) | touching ura's moment list, the editor, saving, annotations or Ollama drafts |
| [docs/ANALYTICS.md](docs/ANALYTICS.md) | touching omote's page transitions, layers, links or anything that sends Google Analytics events |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | adding a migration, or touching the maintenance commands in `server/src/cmd/`, curation export/import or `tools/` |
