# Kernelboard

This is the repo for Kernelboard, the webapp front end for GPU MODE. Kernelboard
is a friendly source for information about GPU kernels submitted to the Discord
cluster manager, and contains helpful links related to GPU MODE.

## Development environment

Here's how to get started:

### Quick Start (News Tab Only)

If you just want to test the news section without setting up the full database:

1. Create a minimal `.env` file in the root directory:

   ```env
   SECRET_KEY=dev
   FLASK_DEBUG=1
   DATABASE_URL=postgresql://dummy:dummy@localhost/dummy
   REDIS_URL=redis://localhost:6379
   DISCORD_CLUSTER_MANAGER_API_BASE_URL=http://dummy
   DISCORD_CLIENT_ID=dummy
   DISCORD_CLIENT_SECRET=dummy
   ```

2. Set up Python environment:

   ```shell
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

3. In one terminal, run Flask:

   ```shell
   flask --app kernelboard run --debug
   ```

   **macOS users:** Port 5000 is often used by AirPlay Receiver. If you see "Address already in use", either disable AirPlay Receiver in System Settings, or use a different port:

   ```shell
   flask --app kernelboard run --no-debugger --port 5001
   ```

4. In another terminal, run the frontend dev server:

   ```shell
   cd frontend && npm install && npm run dev
   ```

5. Open your browser to: `http://localhost:5173/news`

   You can test direct blog links like:
   - `http://localhost:5173/news/irl-at-accel`
   - `http://localhost:5173/news/amd-second-competition`

### Full Development Setup

For working on the full application (leaderboard, submissions, etc.):

Here's how to get started:

1. Create and activate a virtual environment:

   ```shell
   python3 -m venv .venv
   source .venv/bin/activate
   ```

2. Install dependencies:

   ```shell
   pip install -r requirements.txt
   ```

   ```shell
   npm install
   ```

3. Docker is required for running the test suite, so please ensure you have it
   installed.

4. Next, you'll need a Postgres database to store leaderboard information. Feel
   free to set this up wherever works best for you -- running it on your local
   machine (directly or with Docker) is usually a smooth way to get going. Once
   your database is up and running, load it with sample data using the provided
   `tests/data.sql` file:

   ```shell
   createdb kernelboard
   psql [postgres_options] kernelboard < tests/data.sql
   ```

   Or, download a database snapshot from Heroku, and install it:

   ```shell
   pg_restore -d kernelboard path/to/snapshot/file
   ```

5. You'll also need a Redis instance to store sessions. Again, feel free to set
   this up in whatever way works best for you.

6. [Optional] if you want to test submission end to end, you need to run and setup [discord-cluster-manager](https://github.com/gpu-mode/kernelbot), otherwise, just set DISCORD_CLUSTER_MANAGER_API_BASE_URL to a dummy url in .env file.

7. Finally, create a .env file in the root directory of your sandbox with
   SECRET_KEY, DATABASE_URL, REDIS_URL and DISCORD_CLUSTER_MANAGER_API_BASE_URL URL entries. The secret key can be
   anything you like; `dev` will work well.

   ```env
   SECRET_KEY=dev
   DATABASE_URL=postgresql://user:password@host:port/kernelboard
   REDIS_URL=redis://localhost:6379
   DISCORD_CLUSTER_MANAGER_API_BASE_URL=http://localhost:8080
   ```

## Running tests

With Docker running:

```shell
pip install -r requirements.txt && pip install -e .
pytest
```

The tests start throwaway Postgres and Redis containers on free ports, load
`tests/data.sql` once, and give each test its own copy of the database. To use
servers you already run instead of Docker, set either or both of:

- `KB_TEST_DATABASE_URL`: a Postgres server URL, e.g.
  `postgresql://postgres@localhost:5432/postgres`. Tests create and drop
  databases on it, and load the data with `psql` from your PATH.
- `KB_TEST_REDIS_URL`: a Redis database URL. Tests flush it, so use a spare
  one, e.g. `redis://localhost:6379/15`.

Coverage: `coverage run -m pytest && coverage report -m`.

## Run the development server

Let's get the development server up and running! Use this command:

```
flask --app kernelboard run --debug
```
Once the server is running, open your browser and visit
http://localhost:5000/health

You should see this response, indicating everything is working:

```json
{
  "service": "kernelboard",
  "status": "healthy"
}
```

## Deployment

Production runs on Northflank, which builds and deploys on every push to
`main`. To try the production server locally (for example after changing
`Procfile` or `gunicorn.conf.py`), run it the way the `Procfile` does:

```
PORT=8000 gunicorn --config gunicorn.conf.py "kernelboard:create_app()"
```

Without `FLASK_DEBUG=1`, `.env` is not loaded, so export its variables first.
Production mode redirects plain HTTP to HTTPS and trusts the proxy's headers,
so check it with:

```
curl -H "X-Forwarded-Proto: https" http://localhost:8000/health
```

## Web App

The frontend (`frontend/`, see `frontend/ARCHITECTURE.md`) is plain TypeScript built with Vite. Here's how to run it and view your changes locally.

### Build for Flask (Static Mode)
To build the frontend and serve it through the Flask backend at `http://localhost:5000/`:

1. Make changes to the frontend code.
2. Run the following command to rebuild the static assets:

```bash
cd frontend && npm run build
```
or at root:
```bash
npm run heroku-postbuild
```

then run the Flask server:
```
flask --app kernelboard run --debug
```

> **Note:** You need to re-run this command **every time** you update the frontend code, as Flask serves from the generated `kernelboard/static/app` folder.

### Development Mode (Live Reload)
To preview frontend changes instantly (without rebuilding manually each time):
1. Start the Flask backend server as shown above.
2. In a new terminal, run:

```bash
cd frontend && npm run dev
```

3. Open the dev server (e.g. `http://localhost:5173/home`) in your browser.

> In this mode, the frontend is served separately with hot-reloading. Use it for faster iteration during development.

### Test submission
we pass the submission job to [discord-cluster-manager](https://github.com/gpu-mode/kernelbot), which will run the job and return the result to the gpumode backend. To test locally end-to-end, you should follow the instructions in the [discord-cluster-manager](https://github.com/gpu-mode/kernelbot) repo to set up the server locally.

 then run the server:
```bash
python src/kernelbot/main.py --debug
```
and pass the url to your .env file:
```env
DISCORD_CLUSTER_MANAGER_API_BASE_URL=http://localhost:8080
```
Please notice, you need to make sure both of them connects to same db instance.

## PR Preview Deployments

This project supports automatic PR preview deployments via Heroku Review Apps. When you open a PR, a preview environment is automatically created.

For setup instructions, see [docs/review-apps-setup.md](docs/review-apps-setup.md).
