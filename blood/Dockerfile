# A small Linux box that builds the Blood parts, for computers Blood has no compiler for, such as Macs with an Intel processor.
# Nobody needs it to run FileWall. "npm run blood" uses it.
FROM --platform=linux/amd64 debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git clang lld && rm -rf /var/lib/apt/lists/*
ARG VERSION=0.0.28
ARG SHA256=6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b
RUN curl -fsSL -o /tmp/blood.tar.gz "https://github.com/anomalyco/blood/releases/download/v${VERSION}/blood-${VERSION}-linux-x86_64.tar.gz" \
 && echo "${SHA256}  /tmp/blood.tar.gz" | sha256sum -c - \
 && mkdir -p "/root/.blood/toolchains/v${VERSION}" /tmp/x && tar -xzf /tmp/blood.tar.gz -C /tmp/x \
 && cp -a "$(dirname "$(find /tmp/x -type f -name blood | head -1)")/." "/root/.blood/toolchains/v${VERSION}/" \
 && ln -s "toolchains/v${VERSION}" /root/.blood/default && rm -rf /tmp/x /tmp/blood.tar.gz
ENV PATH="/root/.blood/default:${PATH}"
WORKDIR /work
CMD ["blood", "--version"]
