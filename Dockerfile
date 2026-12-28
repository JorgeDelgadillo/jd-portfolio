# Multi-stage Dockerfile for jd-portfolio (Blood + blood-web + Tailwind CSS v4)
FROM ubuntu:24.04 AS toolchain

ARG BLOOD_VERSION=0.0.25
ARG TAILWIND_VERSION=4.3.5
ARG TARGETARCH=amd64

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    clang \
    curl \
    lld \
    && rm -rf /var/lib/apt/lists/*

# Install Blood compiler toolchain (SHA-256 verified by official installer)
RUN curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.sh -o /tmp/install_blood.sh \
    && sh /tmp/install_blood.sh --version "${BLOOD_VERSION}" --root /opt/blood \
    && rm -f /tmp/install_blood.sh

# Install Tailwind CSS v4 standalone CLI (zero Node/npm required)
RUN TW_ARCH="$(if [ "$TARGETARCH" = "arm64" ]; then echo "arm64"; else echo "x64"; fi)" \
    && curl -fsSL "https://github.com/tailwindlabs/tailwindcss/releases/download/v${TAILWIND_VERSION}/tailwindcss-linux-${TW_ARCH}" -o /usr/local/bin/tailwindcss \
    && chmod +x /usr/local/bin/tailwindcss

ENV PATH="/opt/blood/bin:${PATH}"

# Build stage
FROM toolchain AS build
ARG GA_ID=""
ARG VITE_GA_ID=""
ENV GA_ID="${GA_ID}"
ENV VITE_GA_ID="${VITE_GA_ID}"

WORKDIR /app
COPY workspace.blood ./
COPY vendor ./vendor
COPY app ./app
COPY site ./site
COPY styles ./styles
COPY scripts ./scripts
COPY public ./public

RUN chmod +x scripts/build.sh \
    && blood check --all-errors app/ site/ \
    && blood test app/app_tests.blood site/site_tests.blood --engine native \
    && ./scripts/build.sh /app/dist

# Development stage (serves built static site on port 5173)
FROM nginx:stable-alpine AS dev
COPY --from=build /app/dist /usr/share/nginx/html
RUN sed -i 's/listen       80;/listen       5173;/' /etc/nginx/conf.d/default.conf
EXPOSE 5173
CMD ["nginx", "-g", "daemon off;"]

# Production stage
FROM nginx:stable-alpine AS production
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
