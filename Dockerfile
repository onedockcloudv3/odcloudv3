FROM node:22-bookworm-slim

WORKDIR /app

# Install from the lockfile so builds are reproducible.
COPY package.json package-lock.json ./
RUN npm ci

# The API imports shared packages and serves files from apps/web,
# so the complete monorepo source must be present at runtime.
COPY . .

# Catch TypeScript errors during the image build, then remove
# development-only packages from the runtime image.
RUN npm run typecheck && npm prune --omit=dev

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["npm", "start"]
