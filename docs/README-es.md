# Flisk: toda tu aplicación, funcionando en tu ordenador con un solo comando

[![Test coverage](https://raw.githubusercontent.com/flisk-sh/flisk-cli/main/docs/assets/coverage.svg)](https://github.com/flisk-sh/flisk-cli/blob/main/docs/assets/coverage.svg)

[English](../README.md) | [简体中文](README-zh_cn.md) | [繁體中文](README-zh_tw.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [Türkçe](README-tr.md) | [Tiếng Việt](README-vi.md) | [ไทย](README-th.md) | [Deutsch](README-de.md) | Español | [Français](README-fr.md) | [Українська](README-uk.md) | [Polski](README-pl.md) | [Português (Brasil)](README-pt-BR.md) | [العربية](README-ar.md) | [فارسی](README-fa.md) | [Bahasa Indonesia](README-id.md) | [Italiano](README-it.md) | [Ελληνικά](README-el.md) | [മലയാളം](README-ml.md) | [Română](README-ro.md)


Flisk es una herramienta de línea de comandos para el desarrollo local. Ejecuta cada parte de tu aplicación (API, sitio web, workers, agentes de IA, base de datos) en tu ordenador detrás de una única dirección local, y recarga una parte cuando la guardas. Describes cada parte en un pequeño `service.json`; Flisk genera a partir de él los Dockerfiles, el archivo Compose y el Tiltfile, y los mantiene sincronizados. No despliega: la producción sigue en tus propias herramientas.

Inicio rápido:

```bash
npx @flisk-sh/flisk@latest demo
```

¿Quieres elegir tu propio stack? Responde unas preguntas con las flechas y Enter:

```bash
npx @flisk-sh/flisk create
```

```bash
mkdir my-shop && cd my-shop
flisk project --yes
flisk resource orders-api --type backend --stack shop --yes
flisk resource shop-web --type frontend --stack shop --yes
flisk up shop
```

La guía completa está en el [README en inglés](../README.md).
