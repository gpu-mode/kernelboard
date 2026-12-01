Run your kernel on GPU MODE's hosted GPUs with `popcorn-cli`. You don't need a local GPU.

## 1) Install `popcorn-cli`

```bash
curl -fsSL https://raw.githubusercontent.com/gpu-mode/popcorn-cli/main/install.sh | bash
```

Restart your terminal after installation. For Windows, follow the [installation guide](https://github.com/gpu-mode/popcorn-cli#installation).

## 2) Register your account

```bash
popcorn-cli register discord
```

You can also use `popcorn-cli register github`.

## 3) Download a starter kernel

In a new project folder, download the PMPP v3 grayscale example:

```bash
curl -fLO https://raw.githubusercontent.com/gpu-mode/reference-kernels/main/problems/pmpp_v3/grayscale_py/submission.py
```

In Windows PowerShell, use `curl.exe` in place of `curl` for this download.

## 4) Make your first submission

```bash
popcorn-cli submit --gpu A100 --leaderboard grayscale_v3 --mode leaderboard submission.py
```

The CLI reports your result. Open the grayscale_v3 leaderboard to see the rankings, then edit `submission.py` and submit again.

For another problem, use its Starter Code tab and change `--leaderboard` and `--gpu` to match. You can also run `popcorn-cli setup` to choose a problem and create a project with a starter kernel and agent skills; enter the folder it creates before submitting.

See the [popcorn-cli documentation](https://github.com/gpu-mode/popcorn-cli) for more commands.
