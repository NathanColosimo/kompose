# Worktrees

Every agent works in its own git worktree. This note covers how a checkout becomes ready to work in: its `.env` files and its packages.

## One script

`scripts/setup-worktree.sh` makes a checkout ready, and is safe to run again. It copies the git-ignored `.env` files the checkout lacks from the main checkout. Then it runs `bun install`, so Bun decides whether the packages match. A run with nothing to do takes under 0.1 s.

| When | What runs the script |
| --- | --- |
| T3 Code makes a worktree | The "Set up worktree" action in `t3.json`. The agent starts when it ends. |
| `git worktree add`, `git checkout`, `git switch` | git's `post-checkout` hook |
| `git merge`, `git pull` | `post-merge`, unless the merge stopped on a conflict |
| `git rebase` | `post-checkout` when it starts, `post-rewrite` when it ends |
| Claude Code makes its own worktree | Nothing. It copies the `.env` files (`.worktreeinclude`) and runs no hooks, so run the script. |
| A merge that stopped on a conflict, `git rebase --abort`, `git reset --hard`, `git stash pop`, `git cherry-pick` | Nothing, because git runs no hook for them. Run the script. |

T3 Code runs the action it has saved for the project on that machine, not `t3.json`. After changing the command, change the saved action on each machine (Settings, Projects, Actions).

A failed setup action stops T3 Code from starting the agent, so the action installs without `--frozen-lockfile`.

## Hooks

Each hook is a `hook.setup-<hook>` entry in the clone's git config. To turn one off: `git config set hook.setup-post-checkout.enabled false`.

- **Checking out a branch runs that branch's script.** Read a pull request from a fork with `gh pr diff`, and don't check it out.
- On a Mac a branch switch takes 0.18 s with the hooks and 0.09 s without.

**Dropped: `core.hooksPath` set to a folder in the repo.** Git LFS rewrote a tracked hook there that matched one of its old templates. Claude Code replaced the setting with the main checkout's absolute path when it made a worktree. And a branch from before the folder ran no hooks at all, Git LFS's included.

## Bun's shared store

With `globalStore = true` in `~/.bunfig.toml`, a worktree links most packages from Bun's cache and copies the rest: 47,778 files, against about 110,000. It is a setting of the machine. CI and releases install without it.

- **A package that looks for another without declaring it can't find it from the store.** `packageExtensions` in `package.json` declares those. The React Compiler looks for `react-native-reanimated` this way. Without its entry 3,876 of the iOS bundle's 369,479 lines came out different, and Metro's cache, which the worktrees on a machine share, handed that code to the others. With the entry the bundle is byte-identical with the store on and off.
- **`debug` can't find `supports-color`** in the web server bundle. Only log colour changes, so it has no entry.
- **`bun pm cache rm` deletes what every worktree on the machine links to.** Each is broken until the script runs in it again, which downloads the packages again.

**Dropped: declaring every undeclared peer**, 154 entries against 9. Every package became a link, but the desktop and iOS builds broke.

## Snapshots on btrfs

On btrfs a worktree's `node_modules` is its own subvolume. The first install for a lockfile is saved as a snapshot, and each later worktree with the same lockfile starts from a snapshot of that one.

Measured on 2027-01-01 with the shared store on. The worktree column leaves out the task parser's model, a 14 MB Git LFS file.

| Drive | First install for a lockfile | Each later worktree, `git worktree add` included |
| --- | --- | --- |
| SSD | 0.9 to 1.0 s, 114 MB written | 0.18 to 0.22 s, 10 MB |
| Hard disks | 1.9 s, and 13.4 s with nothing cached; 116 MB | 0.37 to 0.38 s, 11 MB |

Three worktrees at once took 0.21 s and 32 MB on the SSD.

To delete the saved ones, `rm -rf` the `saved-node_modules` folder in the main checkout's `.git`. `btrfs subvolume delete` needs root.

**Dropped on btrfs:** a copy that shares data with the original (`cp --reflink`) is slower than installing, and `--backend=copyfile` no longer differs from a plain install, since hard links can't leave a subvolume and Bun falls back to copies that share data.

## Dropped for every machine

- **A stamp file that skips the install.** Bun's own check is as fast (40 ms), and the file was wrong after any install the script didn't run.
- **Copying a whole prepared checkout.** 0.06 s faster than the store on a Mac, and stale build output comes along.
- **No install until the first command needs it.** Lint, type-check and builds fail at once, and the first of them pays for the install anyway.
- **Starting the agent while the setup runs.** With a second or less to save, the agent could run before its packages exist.
- **A smaller checkout.** It saves 0.1 s and 23 MB, and drops the task parser's model and the agent skills.
