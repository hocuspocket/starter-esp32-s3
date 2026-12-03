# The project's build image: ESP-IDF 6.0.2 by digest, Node 22.23.2 by checksum,
# the packages in package-lock.json and the Espressif components in
# firmware/dependencies.lock. A firmware build in it
# fetches nothing (docs/BUILDING-FIRMWARE.md runs one with the network off).
#
#   podman build -f .devcontainer/Dockerfile -t hocuspocket-build .
#
# The build context is the repository root, and only package.json,
# package-lock.json and the firmware's component manifest and lock file are
# copied from it (.devcontainer/Dockerfile.dockerignore).

FROM docker.io/espressif/idf:v6.0.2@sha256:0d8c9773d48a327233f9c1d7c654ff0bcf133ae24503ea2e97a57cfe02b8cb67

# From https://nodejs.org/dist/v22.23.2/SHASUMS256.txt
ARG NODE_VERSION=22.23.2
ARG NODE_SHA256_AMD64=d60acfe00a2932254bb0ad20e01b0d74397a0875595de719654b214f4b03f307
ARG NODE_SHA256_ARM64=fff4078c5def658577f92c88db7db3bc0072924bfb93fe52c1e744a54e94abb8

RUN set -eu; \
    case "$(dpkg --print-architecture)" in \
      amd64) arch=x64; sum="$NODE_SHA256_AMD64" ;; \
      arm64) arch=arm64; sum="$NODE_SHA256_ARM64" ;; \
      *) echo "no Node checksum for $(dpkg --print-architecture)"; exit 1 ;; \
    esac; \
    curl -fsSLo /tmp/node.tar.xz "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-$arch.tar.xz"; \
    echo "$sum  /tmp/node.tar.xz" | sha256sum -c -; \
    tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1 --no-same-owner --exclude=CHANGELOG.md --exclude=README.md --exclude=LICENSE; \
    rm /tmp/node.tar.xz; \
    node --version

# The lockfile's packages, without their install scripts. The tools load them
# through NODE_PATH, so nothing is linked into a checkout, and a checkout whose
# package-lock.json is not this one is refused by `cmp` before a build
# (docs/BUILDING-FIRMWARE.md).
COPY package.json package-lock.json /opt/hocus/
RUN cd /opt/hocus && npm ci --ignore-scripts --no-audit --no-fund && npm cache clean --force
ENV NODE_PATH=/opt/hocus/node_modules

# Espressif's components, at the versions and hashes firmware/dependencies.lock
# names, fetched once into the component manager's cache by configuring a
# stand-in project with the same manifest and lock file. A build then copies
# them from the cache and needs no registry. If the lock file changes, the
# build reaches for the registry and, with no network, stops.
ENV IDF_COMPONENT_CACHE_PATH=/opt/hocus/idf-components
COPY firmware/main/idf_component.yml /tmp/components/main/
COPY firmware/dependencies.lock /tmp/components/
# export.sh needs bash and unset variables allowed, hence bash -c and set +u.
RUN bash -c 'set -eu; cd /tmp/components; \
    printf "cmake_minimum_required(VERSION 3.16)\ninclude(\$ENV{IDF_PATH}/tools/cmake/project.cmake)\nproject(components)\n" > CMakeLists.txt; \
    echo "idf_component_register()" > main/CMakeLists.txt; \
    cp dependencies.lock /tmp/locked; \
    set +u; . "$IDF_PATH/export.sh" > /dev/null; set -u; \
    idf.py -B build -D IDF_TARGET=esp32s3 reconfigure > /tmp/reconfigure.log 2>&1 || { tail -30 /tmp/reconfigure.log; exit 1; }; \
    cmp /tmp/locked dependencies.lock; \
    cd / && rm -rf /tmp/components /tmp/locked /tmp/reconfigure.log; \
    ls "$IDF_COMPONENT_CACHE_PATH"'
