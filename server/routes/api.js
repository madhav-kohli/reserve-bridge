import { Router } from "express";
import { requireAuth } from "../auth/jwt.js";
import * as authController from "../controllers/authController.js";
import * as channelController from "../controllers/channelController.js";
import * as posController from "../controllers/posController.js";
import * as reservationController from "../controllers/reservationController.js";
import * as restaurantController from "../controllers/restaurantController.js";
import { asyncHandler, rateLimitWrites } from "../controllers/shared.js";
import { AppError } from "../errors.js";
const apiRouter = Router();
apiRouter.get("/health", asyncHandler(restaurantController.getHealth));
apiRouter.get("/restaurants", asyncHandler(restaurantController.listPublicRestaurants));
apiRouter.get("/auth/status", asyncHandler(authController.getAuthStatus));
apiRouter.post("/auth/register", rateLimitWrites, asyncHandler(authController.register));
apiRouter.post("/auth/login", rateLimitWrites, asyncHandler(authController.login));
apiRouter.get("/auth/me", requireAuth, asyncHandler(authController.getMe));
apiRouter.get("/my/restaurants", requireAuth, asyncHandler(restaurantController.listMyRestaurants));
apiRouter.post("/restaurants", requireAuth, rateLimitWrites, asyncHandler(restaurantController.createRestaurant));
apiRouter.get("/restaurants/:restaurantId/availability", requireAuth, asyncHandler(restaurantController.getAvailability));
apiRouter.patch("/restaurants/:restaurantId/rules", requireAuth, rateLimitWrites, asyncHandler(restaurantController.updateRules));
apiRouter.post("/integrations/inbound-booking", rateLimitWrites, asyncHandler(channelController.inboundBooking));
apiRouter.get("/channels/keys", requireAuth, asyncHandler(channelController.listChannelKeys));
apiRouter.post("/channels/keys", requireAuth, rateLimitWrites, asyncHandler(channelController.createChannelKey));
apiRouter.delete("/channels/keys/:id", requireAuth, rateLimitWrites, asyncHandler(channelController.revokeChannelKey));
apiRouter.post("/channels/simulate", requireAuth, rateLimitWrites, asyncHandler(channelController.simulateChannelBooking));
apiRouter.get("/public/restaurants/:slug", asyncHandler(channelController.getPublicRestaurant));
apiRouter.post("/public/restaurants/:slug/book", rateLimitWrites, asyncHandler(channelController.bookPublicSlot));
apiRouter.get("/reservations", requireAuth, asyncHandler(reservationController.listReservations));
apiRouter.post("/reservations/hold", requireAuth, rateLimitWrites, asyncHandler(reservationController.hold));
apiRouter.post("/reservations/:id/confirm", requireAuth, rateLimitWrites, asyncHandler(reservationController.confirm));
apiRouter.post("/reservations/:id/seat", requireAuth, rateLimitWrites, asyncHandler(reservationController.seat));
apiRouter.post("/reservations/:id/complete", requireAuth, rateLimitWrites, asyncHandler(reservationController.complete));
apiRouter.post("/reservations/:id/cancel", requireAuth, rateLimitWrites, asyncHandler(reservationController.cancel));
apiRouter.post("/reservations/:id/reschedule", requireAuth, rateLimitWrites, asyncHandler(reservationController.reschedule));
apiRouter.get("/waitlist", requireAuth, asyncHandler(reservationController.listWaitlist));
apiRouter.post("/waitlist", requireAuth, rateLimitWrites, asyncHandler(reservationController.createWaitlist));
apiRouter.post("/waitlist/:id/promote", requireAuth, rateLimitWrites, asyncHandler(reservationController.promoteWaitlist));
apiRouter.post("/concurrency/burst", requireAuth, asyncHandler(reservationController.runBurst));
apiRouter.get("/concurrency/invariants", requireAuth, asyncHandler(reservationController.checkInvariants));
apiRouter.get("/audit", requireAuth, asyncHandler(reservationController.getAudit));
apiRouter.post("/outbox/flush", requireAuth, asyncHandler(reservationController.flushOutbox));
apiRouter.post("/maintenance/sweep-holds", requireAuth, asyncHandler(reservationController.sweepHolds));
apiRouter.post("/maintenance/reset", requireAuth, asyncHandler(reservationController.resetDemoState));
apiRouter.get("/menu", requireAuth, asyncHandler(posController.listMenu));
apiRouter.post("/menu/seed", requireAuth, rateLimitWrites, asyncHandler(posController.seedMenu));
apiRouter.post("/menu", requireAuth, rateLimitWrites, asyncHandler(posController.createMenuItem));
apiRouter.patch("/menu/:id", requireAuth, rateLimitWrites, asyncHandler(posController.updateMenuItem));
apiRouter.delete("/menu/:id", requireAuth, rateLimitWrites, asyncHandler(posController.deleteMenuItem));
apiRouter.get("/orders", requireAuth, asyncHandler(posController.listOrders));
apiRouter.post("/orders/open", requireAuth, rateLimitWrites, asyncHandler(posController.openOrder));
apiRouter.post("/orders/:id/items", requireAuth, rateLimitWrites, asyncHandler(posController.addOrderItem));
apiRouter.patch("/orders/:id/items/:itemId", requireAuth, rateLimitWrites, asyncHandler(posController.updateOrderItemQty));
apiRouter.post("/orders/:id/kot", requireAuth, rateLimitWrites, asyncHandler(posController.sendOrderKot));
apiRouter.patch("/orders/:id/charges", requireAuth, rateLimitWrites, asyncHandler(posController.updateOrderCharges));
apiRouter.post("/orders/:id/settle", requireAuth, rateLimitWrites, asyncHandler(posController.settleOrder));
apiRouter.get("/kot", requireAuth, asyncHandler(posController.listKot));
apiRouter.patch("/kot/:id/status", requireAuth, rateLimitWrites, asyncHandler(posController.updateKotStatus));
apiRouter.get("/reports/shift", requireAuth, asyncHandler(posController.getShiftReport));
apiRouter.use((err, _req, res, _next) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        details: err.details || null
      }
    });
  }
  console.error("[ReserveBridge API Error]", err);
  res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected server error occurred while processing the request."
    }
  });
});
export {
  apiRouter
};
