FROM rust:1.77.1-bookworm AS build
WORKDIR /src
COPY . .
RUN cargo build --locked --release -p worka-server

FROM debian:bookworm-slim
RUN useradd --system --no-create-home --shell /usr/sbin/nologin worka \
    && install -d -o worka -g worka /var/lib/worka
COPY --from=build /src/target/release/worka-server /usr/local/bin/worka-server
USER worka
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/worka-server"]
