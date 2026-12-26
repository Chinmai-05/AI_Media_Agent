# Social.ai image generation with Colab

Social.ai calls Colab from its Next.js server. The browser never receives the Colab token. Colab returns image bytes as base64; Social.ai writes those bytes to `public/uploads` and creates a workspace scoped `MediaAsset`. The saved file remains available after a Colab session ends, provided the Social.ai project storage directory is retained.

## First run

1. Open `notebooks/social_ai_sd15_colab.ipynb` in Google Colab.
2. In **Runtime → Change runtime type**, select **GPU**. Run the notebook cells from top to bottom. The first model load downloads SD 1.5 and can take several minutes.
3. If Hugging Face requires access, accept the model terms on its model page and set `HF_TOKEN` in Colab Secrets. Never commit or share the token. The notebook verifies CUDA and refuses to start without a GPU.
4. Leave the final API/tunnel cell running. Copy its printed `COLAB_IMAGE_API_URL` and `COLAB_IMAGE_API_TOKEN` into the server's ignored `.env` file. Set `AI_IMAGE_PROVIDER="colab"` and `AI_IMAGE_API_KEY=""`. Keep these values server-side.
5. Restart `npm run dev`, sign in, set the workspace to **Live** mode, then open **AI Studio → Images** and generate. The image should show `Stable Diffusion 1.5 (Google Colab GPU)` and will already be in **Media**.

The quick tunnel URL and session token change when Colab restarts. Each new runtime requires selecting GPU, running all cells, replacing both values in `.env`, and restarting the Social.ai server. Colab runtimes can disconnect or expire; generation reports an error until the notebook and tunnel are running again. A quick tunnel exposes a public address, but the API requires the randomly generated bearer token for both health and generation calls. Do not share the token or saved notebook outputs.

## Settings and limitations

The interface supports 1:1, 4:5, 9:16, and 16:9 presets at conservative dimensions up to 672×384/384×672, 10–40 inference steps, a negative prompt, and an optional seed. The API independently validates values and refuses CPU fallback. The notebook returns one PNG per request and limits dimensions/steps to reduce GPU memory failures. A request can take up to three minutes.

Generated files are stored locally under `public/uploads`, with prompt, negative prompt, settings, model, timestamp, dimensions and seed recorded in `MediaAsset`. Images can be selected in the existing post composer from the media library; generation never publishes a post. Back up `public/uploads` along with the database. This repo has no conversation or chatbot history model/routes, so generation cannot yet retrieve prior-chat context or associate an image with a conversation.

## Database update

The Prisma schema adds nullable generation metadata columns to the existing `MediaAsset` model. The additive SQL migration is in `prisma/migrations/20261020150000_add_image_generation_metadata/migration.sql`. Apply it to a different SQLite database with `npx prisma db execute --file prisma/migrations/20261020150000_add_image_generation_metadata/migration.sql --schema prisma/schema.prisma`, then run `npm run db:generate`. This checkout's `prisma/dev.db` already received the six nullable columns. Back up the database before applying the migration elsewhere; it does not reset or delete existing data.

