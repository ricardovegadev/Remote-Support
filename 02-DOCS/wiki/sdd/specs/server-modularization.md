---
type: spec
title: Spec — Modularización del servidor BFF (re-alineada a main)
description: WHAT and WHY para desacoplar el servidor monolítico actual en módulos por dominio sin alterar contratos ni perder hardening reciente.
tags: [sdd, spec, architecture, refactor]
timestamp: 2026-11-30T15:50:00Z
topic: sdd
slug: server-modularization
status: clarified
---

# Spec — Modularización del servidor BFF (re-alineada a `main`)

> Slug: `server-modularization` · Status: clarified · Created: 2026-11-30
> Inherits: [constitution](../constitution.md)

## Problem & why

El punto de entrada del backend concentra casi diez mil líneas de lógica de configuración, autenticación, telemetría, tickets, privacidad ARCO, IA, pagos y administración en un solo archivo. Esta concentración eleva el riesgo de regresiones en cambios cotidianos, supera con creces el presupuesto de revisión por entrega (`400` líneas) y dificulta aislar responsabilidades por dominio. Además, el intento previo de modularización quedó desfasado respecto al estado actual de `main` y no es mergeable sin riesgo de pérdida de comportamiento.

## Cost of not building it

Cada cambio futuro en pagos, IA, tickets o gobierno seguirá tocando un archivo monolítico de ~9,900 líneas calificado como Tier 2 (revisión humana obligatoria). Eso ralentiza cada PR, aumenta la probabilidad de efectos colaterales entre dominios no relacionados y mantiene inutilizable la suite de pruebas del servidor en Windows por un fallo de invocación local.

## The cheapest alternative

Dejar el monolito intacto y limitarse a separar secciones con comentarios o corregir únicamente el fallo de pruebas en Windows. Esto evita el riesgo inmediato de mover código, pero no resuelve el acoplamiento ni permite revisar cambios por dominio dentro del presupuesto de revisión.

## Goals

- Separar la lógica del backend en módulos cohesivos por dominio partiendo 100 % del estado actual de `main` (`ad6f3b5`), usando las ramas previas solo como referencia de nomenclatura y organización.
- Ejecutar la transición en entregas incrementales verificables por dominio (slices), respetando el presupuesto de revisión por entrega.
- Mantener intactos todos los contratos HTTP, códigos de estado, reglas de autorización, límites de tasa y protecciones de seguridad/privacidad existentes.
- Asegurar que la suite completa de pruebas del proyecto (`npm test`) ejecute y pase localmente en Windows en cada slice como evidencia de contrato.

## Non-goals / out of scope

- No se añaden funcionalidades nuevas de negocio, nuevos endpoints ni cambios de precios, planes o reglas legales.
- No se modifican esquemas de base de datos, migraciones ni políticas RLS.
- No se hace cherry-pick ni merge directo de las ramas antiguas `refactor/server-modularization-phase1..4`.
- No se rediseña la interfaz frontend ni se alteran contratos consumidos por el cliente.

## Users & context

- **Equipo de desarrollo y revisores humanos:** necesitan diffs acotados por dominio para poder auditar cambios Tier 2 sin revisar miles de líneas mezcladas.
- **Usuarios finales, operadores y administradores de Remote Support 365:** dependen de que todos los flujos (triaje IA, tickets, reconexión, pagos PCI-DSS, privacidad ARCO y panel admin) sigan respondiendo exactamente igual durante y después de la modularización.

## What the user can do

El operador/desarrollador puede ejecutar el servidor, compilar el proyecto y correr la suite de verificación completa después de cada slice incremental, mientras los consumidores del sistema (portal cliente, portal técnico y centro de operaciones) continúan usando todas las capacidades actuales sin interrupción.

## What result they get

El servidor arranca y responde con el mismo comportamiento observable (mismas rutas, respuestas JSON, cabeceras de seguridad, códigos de error y aislamiento de roles) que el monolito actual en `main` (`ad6f3b5`), pero con responsabilidades separadas por dominio y un punto de entrada ligero. La referencia observable son las respuestas y aserciones actuales de la suite de pruebas y el compilado limpio de TypeScript y Vite.

## What it must respect

- Todos los principios de [constitution.md](../constitution.md), en especial: compilación TypeScript limpia (`npm run lint`), build de producción (`npm run build`), separación estricta de planes comerciales, aislamiento de secretos en servidor, cumplimiento PCI-DSS y reglas GDPR/+18.
- Las reglas de revisión de [REVIEW.md](../../../../REVIEW.md) para rutas Tier 2 (`Always-human paths`).
- Los contratos documentados en [server-bff.md](../../architecture/server-bff.md) y [stripe-paypal.md](../../payments/stripe-paypal.md).

## How it proves it

En cada slice incremental se ejecutan tres comprobaciones reales con salida verificable:
1. Comprobación estricta de tipos (`npm run lint`).
2. Suite completa de pruebas unitarias y de integración del servidor (`npm test`), incluyendo la ejecución efectiva en Windows de la suite de servidor sin error `ENOENT`.
3. Compilación de producción (`npm run build`).

## Behaviour

- **Main path:** Cada dominio extraído expone exactamente el mismo comportamiento externo que tenía en el monolito: mismas rutas, validaciones de entrada, reglas de autorización por rol/token, respuestas y registro de auditoría/telemetría.
- **Edge cases:** Variables de entorno opcionales ausentes (modo sandbox/fallback determinista en IA, pagos y almacenamiento), peticiones concurrentes con límite de tasa, tokens inválidos o expirados y ejecución de pruebas en Windows y Linux.
- **Error paths:** Los errores de validación, autenticación (`401`/`403`), límite de tasa (`429`) y fallos internos (`500`) mantienen el mismo formato de respuesta y siguen sin filtrar secretos, trazas internas ni datos sensibles en modo producción.

## Acceptance criteria

- Given el código actual en `main` (`ad6f3b5`), When se corrige la invocación de pruebas del servidor en Windows, Then `npm test` ejecuta todos los archivos de prueba configurados y pasa sin errores `ENOENT`.
- Given cada slice incremental de extracción por dominio, When se compara el comportamiento externo frente a `main`, Then todos los endpoints existentes conservan su ruta, método, autenticación, validación y formato de respuesta.
- Given cada slice completado, When se ejecutan `npm run lint`, `npm test` y `npm run build`, Then los tres comandos terminan con código de salida `0`.
- Given el estado final tras completar todos los slices, When se inspecciona el punto de entrada del servidor, Then únicamente contiene inicialización, middlewares globales, montaje de rutas por dominio y arranque/cierre, sin lógica de negocio ni consultas inline.

## Points to clarify

- **suposición tomada** — El fix de compatibilidad en Windows para la suite del servidor se incluye como primer paso habilitador antes de extraer el primer dominio. *Base:* Sin este fix no es posible cumplir la exigencia de pasar `npm test` completo en cada slice. *Riesgo:* Ninguno en producción, solo afecta al runner de pruebas.
- **decisión diferida** — La limpieza o eliminación de las ramas obsoletas `refactor/server-modularization-phase1..4` queda fuera de esta spec y se decidirá al cerrar el último slice.
- **suposición tomada** — Las carpetas vacías residuales observadas en el árbol local (`src/server/core`, `routes`, `services`) no contienen código rastreado y pueden reutilizarse limpiamente como destino al planificar los slices. *Base:* Verificación previa con `git ls-files`. *Riesgo:* Bajo; `plan` validará el mapa exacto de módulos.
