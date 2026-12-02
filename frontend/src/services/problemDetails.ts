// RFC 9457 problem details. Every API failure arrives in this shape, so components branch on a
// stable identifier, not prose.

   export const PROBLEM_BASE = "https://screenbook.dev/problems";

   export interface ProblemDetail {
     // URI naming the problem kind, e.g. .../problems/seats-unavailable
     type: string;
     title: string;
     status: number;
     detail?: string;
     instance?: string;
     // Problems may carry extra members, such as seatId on seats unavailable.
     [key: string]: unknown;
   }
   
   // The cases the client knows how to react to. Anything else is unknown and gets generic
   // handling.
      export type ProblemSlug =
     | "seats-unavailable"
     | "hold-expired"
     | "hold-already-converted"
     | "showtime-started"
     | "not-found"
     | "validation-failed"
     | "idempotency-key-in-progress"
     | "idempotency-key-reused"
     | "invalid-credentials"
     | "email-taken"
     | "invalid-refresh-token"
     | "invalid-reset-token"
     | "unknown";
   
   export class ApiError extends Error {
     readonly status: number;
     readonly problem: ProblemDetail;
   
     constructor(problem: ProblemDetail) {
       super(problem.detail ?? problem.title);
       this.name = "ApiError";
       this.status = problem.status;
       this.problem = problem;
     }
   
     // Last segment of the type URI. The host can change without the meaning changing, so the
     // slug is what to switch on.
     get slug(): ProblemSlug {
       // Guards the type instead of trusting it. A proxy, CDN or platform error page can return
       // JSON with no type, and a getter that throws would turn a readable failure into a blank
       // screen.
       const type = typeof this.problem.type === "string" ? this.problem.type : "";
       const segment = type.split("/").pop() ?? "";
       switch (segment) {
        case "seats-unavailable":
        case "hold-expired":
        case "hold-already-converted":
        case "showtime-started":
        case "not-found":
        case "validation-failed":
        case "idempotency-key-in-progress":
        case "idempotency-key-reused":
        case "invalid-credentials":
        case "email-taken":
        case "invalid-refresh-token":
        case "invalid-reset-token":
          return segment;
        default:
          return "unknown";
      }
     }
   
     is(slug: ProblemSlug): boolean {
       return this.slug === slug;
     }
   }