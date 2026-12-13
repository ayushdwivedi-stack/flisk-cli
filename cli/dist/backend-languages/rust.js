// Copyright (c) 2026 Flisk Landscape contributors
// SPDX-License-Identifier: MIT
import { LOCAL_FRONTEND_CORS_REASON, LOCAL_FRONTEND_ORIGIN_PATTERN, } from "../utils/generated-cors.js";
/**
 * Rust is compiled into the image and has no reload process, so the dev command is only what a developer
 * would run by hand. Tilt rebuilds the image when a watched file changes (the engine returns no live-update rules).
 */
export const RUST_DEV_COMMAND = "cargo run";
export const rustBackendProvider = {
    id: "rust",
    label: "Rust (axum)",
    serverFrameworks: ["axum", "actix"],
    devCommand: RUST_DEV_COMMAND,
    watch: ["src/**/*.rs", "Cargo.toml", "Cargo.lock"],
    gitignore: ["target/"],
    installHint: "cargo build   # optional: Docker builds the image for you",
    createFiles(name) {
        // Cargo package names cannot start with a digit, but resource names can.
        const packageName = /^[0-9]/.test(name) ? `app-${name}` : name;
        return [
            {
                filename: "Cargo.toml",
                content: `[package]
name = "${packageName}"
version = "0.1.0"
edition = "2021"

# The image copies the release binary by this fixed name.
[[bin]]
name = "app"
path = "src/main.rs"

[dependencies]
axum = "0.8"
regex = "1"
serde_json = "1"
tokio = { version = "1", features = ["macros", "rt-multi-thread", "net"] }
tower-http = { version = "0.6", features = ["cors"] }

[dev-dependencies]
tower = { version = "0.5", features = ["util"] }
`,
                description: "Generating Cargo.toml",
                emoji: "📦",
            },
            {
                filename: "src/main.rs",
                content: `use axum::{http::HeaderValue, routing::get, Json, Router};
use regex::Regex;
use serde_json::{json, Value};
use tower_http::cors::{AllowOrigin, Any, CorsLayer};

// ${LOCAL_FRONTEND_CORS_REASON}
fn local_frontend_cors() -> CorsLayer {
    let local_frontend = Regex::new(r"${LOCAL_FRONTEND_ORIGIN_PATTERN}").expect("valid origin pattern");
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(move |origin: &HeaderValue, _| {
            origin.to_str().is_ok_and(|origin| local_frontend.is_match(origin))
        }))
        .allow_methods(Any)
        .allow_headers(Any)
}

fn app() -> Router {
    Router::new()
        .route("/", get(root))
        // Health check: Flisk uses this endpoint to check service health
        .route("/health", get(health))
        .layer(local_frontend_cors())
}

async fn root() -> Json<Value> {
    Json(json!({ "service": "${name}", "version": "1.0.0", "endpoints": ["/health"] }))
}

async fn health() -> Json<Value> {
    Json(json!({ "status": "ok", "service": "${name}" }))
}

fn parse_port(value: &str) -> u16 {
    value.parse::<u16>().ok().filter(|port| *port != 0).unwrap_or(3000)
}

#[tokio::main]
async fn main() {
    let port = parse_port(&std::env::var("PORT").unwrap_or_default());

    // 0.0.0.0 listens on every interface, which Traefik needs inside the container network.
    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}"))
        .await
        .expect("failed to bind the port");
    println!("${name} listening on 0.0.0.0:{port}");
    axum::serve(listener, app()).await.expect("server error");
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{to_bytes, Body},
        http::{header, Request, StatusCode},
    };
    use tower::ServiceExt;

    async fn get_json(uri: &str) -> (StatusCode, Option<String>, Value) {
        let request = Request::builder()
            .uri(uri)
            .body(Body::empty())
            .expect("valid request");
        let response = app().oneshot(request).await.expect("router response");
        let status = response.status();
        let content_type = response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let body = to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("response body");
        let json = serde_json::from_slice(&body).expect("valid json response");
        (status, content_type, json)
    }

    #[tokio::test]
    async fn health_reports_ok() {
        let (status, content_type, body) = get_json("/health").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(content_type.as_deref(), Some("application/json"));
        assert_eq!(body["status"], "ok");
        assert_eq!(body["service"], "${name}");
    }

    #[tokio::test]
    async fn root_reports_service_metadata() {
        let (status, content_type, body) = get_json("/").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(content_type.as_deref(), Some("application/json"));
        assert_eq!(body["service"], "${name}");
        assert_eq!(body["version"], "1.0.0");
        assert_eq!(body["endpoints"], json!(["/health"]));
    }

    #[test]
    fn port_validation() {
        for invalid in ["", "abc", "70000", "0", "-1", "3000.5"] {
            assert_eq!(parse_port(invalid), 3000);
        }
        assert_eq!(parse_port("3001"), 3001);
        assert_eq!(parse_port("65535"), 65535);
    }
}
`,
                description: "Generating backend source and smoke test",
                emoji: "💻",
            },
        ];
    },
};
