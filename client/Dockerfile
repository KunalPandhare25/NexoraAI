ARG TARGETARCH
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --include=dev --ignore-scripts
COPY shared/ ../shared/
COPY client/ ./
ARG VITE_API_URL=/api
RUN --network=none test "$VITE_API_URL" = /api && npm run build

FROM nginx:stable-alpine-slim@sha256:2192246648c6f5e77d39051cc572201eca0eb006a4bad0347eeab4768415b682 AS nginx-base

# Download just the pinned packages for the target architecture.
FROM scratch AS updates-amd64
ADD --checksum=sha256:a3b1ce37f7196f6996a01815b530cbabbef2240880d453302b5a6e5bc9f24dc2 https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/busybox-1.37.0-r35.apk /updates/
ADD --checksum=sha256:be137b9cc3e728ce2535d1f32eaeb7700865e7595562c61a2962913e21bf7b6e https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/busybox-binsh-1.37.0-r35.apk /updates/
ADD --checksum=sha256:80d68aab6e9dbab419e3c0b1db4ad09ba3bd383fcb70661508fc2f1a2625bbcf https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/ssl_client-1.37.0-r35.apk /updates/
ADD --checksum=sha256:7b05bc778b8b25cd880835b40114182bd4d1581717504d0129c810c0a14291cb https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/zlib-1.4-r0.apk /updates/

FROM scratch AS updates-arm64
ADD --checksum=sha256:98d432c13f7dfcfa0e8d2c5d7e10a4f7a8d82149fb29cf22ca717b94fd96c6c9 https://dl-cdn.alpinelinux.org/alpine/v3.24/main/aarch64/busybox-1.37.0-r35.apk /updates/
ADD --checksum=sha256:85d13cc9ae34f3d91be5faa35887691a8297cc88df1c0cafde5a9ee10850b238 https://dl-cdn.alpinelinux.org/alpine/v3.24/main/aarch64/busybox-binsh-1.37.0-r35.apk /updates/
ADD --checksum=sha256:f4b4e14d4497ae214c77ecd3b2a0715819f00dcd4034d6a41cc7a0273a3c7349 https://dl-cdn.alpinelinux.org/alpine/v3.24/main/aarch64/ssl_client-1.37.0-r35.apk /updates/
ADD --checksum=sha256:d3e30d012a3445222b0b4a28f1d4d97ce67387f8b48561921111696da174f0de https://dl-cdn.alpinelinux.org/alpine/v3.24/main/aarch64/zlib-1.4-r0.apk /updates/

FROM updates-${TARGETARCH} AS updates

FROM nginx-base
# apk verifies signatures using the Alpine keys in the pinned runtime.
RUN --mount=from=updates,source=/updates,target=/updates \
    apk add --no-network --repositories-file /dev/null /updates/*.apk
COPY client/nginx.conf /etc/nginx/nginx.conf
RUN printf '%s\n' 'listen 8080;' > /etc/nginx/nexora-listen.conf
COPY --from=build /app/client/dist/ /srv/
USER nginx
EXPOSE 8080
ENTRYPOINT ["nginx", "-g", "daemon off;"]
