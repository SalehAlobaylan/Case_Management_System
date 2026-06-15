import { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { db } from "../../db/connection";
import { waitlist } from "../../db/schema";

const waitlistSchema = z.object({
  email: z.string().email(),
  feedbackType: z.string().optional(),
  feedbackText: z.string().optional(),
});

const waitlistRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post("/", async (request, reply) => {
    try {
      const { email, feedbackType, feedbackText } = waitlistSchema.parse(request.body);
      
      await db.insert(waitlist)
        .values({ email, feedbackType, feedbackText })
        .onConflictDoUpdate({
          target: waitlist.email,
          set: {
            feedbackType: feedbackType,
            feedbackText: feedbackText,
          }
        });
      
      return reply.status(200).send({ success: true, message: "Added to waitlist" });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return reply.status(400).send({ error: "Invalid email address" });
      }
      fastify.log.error(error);
      return reply.status(500).send({ error: "Internal server error" });
    }
  });
};

export default waitlistRoutes;
