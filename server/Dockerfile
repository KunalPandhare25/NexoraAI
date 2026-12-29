FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS dependencies
WORKDIR /app/server
ENV NODE_ENV=production
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
# Copy the Debian runtime libraries used by Node and native canvas. Keep
# package metadata and license notices alongside the libraries for auditing.
RUN set -eu; mkdir -p /runtime/var/lib/dpkg/status.d; \
    for pkg in libc6 libgcc-s1 libstdc++6; do \
      dpkg-query -s "$pkg" > "/runtime/var/lib/dpkg/status.d/$pkg"; \
      dpkg-query -L "$pkg" > /tmp/files; \
      while read -r file; do \
        if [ -f "$file" ]; then echo "$file"; fi; \
      done < /tmp/files > /tmp/installed; \
      tar --no-recursion -cf /tmp/libs.tar -T /tmp/installed; \
      tar -xf /tmp/libs.tar -C /runtime; \
    done; \
    cp --parents /usr/share/doc/gcc-12-base/copyright /runtime/

FROM gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab
COPY --from=dependencies /runtime/ /
WORKDIR /app/server
ENV NODE_ENV=production
COPY --from=dependencies /usr/local/bin/node /usr/local/bin/node
COPY --from=dependencies /app/server/ ./
COPY shared/ ../shared/
COPY server/src/ ./src/
USER 65532:65532
EXPOSE 5000
CMD ["node", "src/server.js"]
