import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 [Social.ai Seeder] Seeding database with realistic initial data...");

  // Clean existing tables in safe order
  await prisma.activityLog.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.analyticsSnapshot.deleteMany();
  await prisma.contentTemplate.deleteMany();
  await prisma.publishingAttempt.deleteMany();
  await prisma.scheduledJob.deleteMany();
  await prisma.postMedia.deleteMany();
  await prisma.postVariant.deleteMany();
  await prisma.post.deleteMany();
  await prisma.mediaAsset.deleteMany();
  await prisma.socialAccountCredential.deleteMany();
  await prisma.socialAccount.deleteMany();
  await prisma.brandKit.deleteMany();
  await prisma.businessProfile.deleteMany();
  await prisma.workspaceMember.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.session.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash("Password123!", 10);

  // 1. Create Primary Demo User (Cafe Owner)
  const user = await prisma.user.create({
    data: {
      email: "demo@social.ai",
      name: "darshan",
      passwordHash,
      role: "ADMIN",
      avatarUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&q=80",
    },
  });

  // 2. Create Workspace (demoMode: true is the safe default for new installations)
  const workspace = await prisma.workspace.create({
    data: {
      name: "Brew Haven Cafe",
      slug: "brew-haven-cafe",
      timezone: "Asia/Kolkata",
      currency: "INR",
      preferredDays: "MON,TUE,WED,THU,FRI,SAT,SUN",
      preferredTimeSlots: "09:30,13:00,17:30,20:00",
      maxPostsPerDay: 4,
      demoMode: true, // DEMO MODE is the default for safety
    },
  });

  // 3. Link Membership
  await prisma.workspaceMember.create({
    data: {
      workspaceId: workspace.id,
      userId: user.id,
      role: "OWNER",
    },
  });

  // 4. Business Profile
  await prisma.businessProfile.create({
    data: {
      workspaceId: workspace.id,
      businessName: "Brew Haven Cafe",
      industry: "Cafe & Hospitality",
      website: "https://brewhaven.example.com",
      description: "An artisanal specialty coffee roastery and community cafe in Indiranagar, Bengaluru. We serve single-origin brews, fresh bakery bakes, and provide high-speed WiFi for remote creators.",
      targetAudience: "College students, software engineers, digital creators, and young professionals aged 18-35",
      location: "Indiranagar, Bengaluru, Karnataka, India",
      timezone: "Asia/Kolkata",
      preferredLanguage: "English",
      marketingObjectives: "Drive weekend footfall, promote seasonal cold brews, build local community engagement",
    },
  });

  // 5. Brand Kit
  await prisma.brandKit.create({
    data: {
      workspaceId: workspace.id,
      brandColors: "#6366F1,#D97706,#10B981,#1E1B4B",
      brandTone: "Friendly, modern, energetic, and craft-conscious",
      writingStyle: "Warm, witty, inviting, and sensory-driven",
      preferredHashtags: "#BrewHavenCafe, #BengaluruEats, #IndiranagarCafe, #SpecialtyCoffee, #CoffeeAddict",
      prohibitedPhrases: "instant coffee, synthetic powder, cheap, guaranteed cure",
      ctaStyle: "Drop by our Indiranagar roastery or tap link in bio to see today's fresh roast!",
      audiencePersonas: JSON.stringify([
        {
          name: "Rohan the Remote Dev",
          age: 26,
          goals: "A quiet aesthetic table, seamless WiFi, and great pour-over coffee.",
        },
        {
          name: "Pooja the College Creative",
          age: 21,
          goals: "Weekend hangout spot with friends, Instagrammable desserts, and iced matchas.",
        },
      ]),
    },
  });

  // 6. Demo Social Accounts
  const igAccount = await prisma.socialAccount.create({
    data: {
      workspaceId: workspace.id,
      platform: "INSTAGRAM",
      accountHandle: "brewhavencafe",
      accountName: "Brew Haven Cafe | Bengaluru",
      avatarUrl: "https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?auto=format&fit=crop&w=256&q=80",
      followerCount: 14850,
      status: "CONNECTED",
      isDemo: true,
      lastSyncedAt: new Date(),
    },
  });

  const xAccount = await prisma.socialAccount.create({
    data: {
      workspaceId: workspace.id,
      platform: "X",
      accountHandle: "brewhaven_blr",
      accountName: "Brew Haven Cafe",
      avatarUrl: "https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=256&q=80",
      followerCount: 6240,
      status: "CONNECTED",
      isDemo: true,
      lastSyncedAt: new Date(),
    },
  });

  const liAccount = await prisma.socialAccount.create({
    data: {
      workspaceId: workspace.id,
      platform: "LINKEDIN",
      accountHandle: "brew-haven-hospitality",
      accountName: "Brew Haven Hospitality Group",
      avatarUrl: "https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=256&q=80",
      followerCount: 3820,
      status: "CONNECTED",
      isDemo: true,
      lastSyncedAt: new Date(),
    },
  });

  const fbAccount = await prisma.socialAccount.create({
    data: {
      workspaceId: workspace.id,
      platform: "FACEBOOK",
      accountHandle: "BrewHavenCafeOfficial",
      accountName: "Brew Haven Cafe Bengaluru",
      avatarUrl: "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=256&q=80",
      followerCount: 9150,
      status: "CONNECTED",
      isDemo: true,
      lastSyncedAt: new Date(),
    },
  });

  // 7. Media Assets
  const media1 = await prisma.mediaAsset.create({
    data: {
      workspaceId: workspace.id,
      filename: "cold-brew-summer.jpg",
      originalName: "cold-brew-summer.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 1250000,
      width: 1200,
      height: 1200,
      storageUrl: "https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?auto=format&fit=crop&w=1200&q=80",
      tags: "cold brew, coffee, iced coffee, summer",
      usageCount: 3,
    },
  });

  const media2 = await prisma.mediaAsset.create({
    data: {
      workspaceId: workspace.id,
      filename: "cafe-interior-vibe.jpg",
      originalName: "cafe-interior-vibe.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 2400000,
      width: 1200,
      height: 800,
      storageUrl: "https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=1200&q=80",
      tags: "interior, seating, co-working, sunlight",
      usageCount: 2,
    },
  });

  const media3 = await prisma.mediaAsset.create({
    data: {
      workspaceId: workspace.id,
      filename: "croissant-latte-art.jpg",
      originalName: "croissant-latte-art.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 1800000,
      width: 1200,
      height: 1200,
      storageUrl: "https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1200&q=80",
      tags: "bakery, latte art, croissant, breakfast",
      usageCount: 1,
    },
  });

  // 8. Pre-seeded Posts across multiple states
  // Post 1: Published Post
  const publishedPost = await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      createdById: user.id,
      title: "Introducing Cascara Nitro Cold Brew",
      content: "Meet our newest summer crush: Cascara Nitro Cold Brew 🧊✨ Infused with dried coffee cherry fruit and pulled fresh on nitrogen tap. Smooth, bubbly, and fruity.",
      status: "PUBLISHED",
      targetPlatforms: "INSTAGRAM,FACEBOOK,X",
      scheduledAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
      publishedAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
      isDemo: true,
      mode: "DEMO",
    },
  });

  await prisma.postMedia.create({
    data: { postId: publishedPost.id, mediaAssetId: media1.id, position: 0 },
  });

  await prisma.postVariant.create({
    data: {
      postId: publishedPost.id,
      platform: "INSTAGRAM",
      socialAccountId: igAccount.id,
      caption: "Meet our newest summer crush: Cascara Nitro Cold Brew 🧊✨ Infused with dried coffee cherry notes and pulled fresh on nitro tap for that creamy Guinness-like head.\n\nAvailable all weekend at our Indiranagar bar.\n\nDrop a ☕ if you're coming over!",
      hashtags: "#BrewHavenCafe #CascaraColdBrew #BengaluruCoffee #NitroBrew",
      mediaUrls: media1.storageUrl,
      status: "PUBLISHED",
      publishedAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
      externalPostId: "ig_demo_9823101",
      isDemo: true,
    },
  });

  await prisma.publishingAttempt.create({
    data: {
      postId: publishedPost.id,
      platform: "INSTAGRAM",
      status: "SIMULATED",
      latencyMs: 380,
      isSimulated: true,
      externalId: "ig_demo_9823101",
      createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
    },
  });

  // Post 2: Scheduled Post for Tomorrow
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  tomorrow.setHours(10, 30, 0, 0);

  const scheduledPost = await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      createdById: user.id,
      title: "Remote Work Wednesdays at Brew Haven",
      content: "High-speed optical fiber, endless pour-overs, and power outlets at every booth. Remote work never looked so productive.",
      status: "SCHEDULED",
      targetPlatforms: "LINKEDIN,INSTAGRAM",
      scheduledAt: tomorrow,
      isDemo: true,
      mode: "DEMO",
    },
  });

  await prisma.postMedia.create({
    data: { postId: scheduledPost.id, mediaAssetId: media2.id, position: 0 },
  });

  await prisma.postVariant.create({
    data: {
      postId: scheduledPost.id,
      platform: "LINKEDIN",
      socialAccountId: liAccount.id,
      caption: "High-speed optical fiber, ergonomic seating, and fresh single-origin espresso on tap. We designed Brew Haven Indiranagar as the ultimate third space for Bengaluru's founders, builders, and remote creators.\n\nWhat environment unlocks your best deep work?",
      hashtags: "#RemoteWork #BangaloreStartups #WorkplaceWellness #CommunitySpaces",
      mediaUrls: media2.storageUrl,
      status: "SCHEDULED",
      isDemo: true,
    },
  });

  await prisma.scheduledJob.create({
    data: {
      postId: scheduledPost.id,
      runAt: tomorrow,
      status: "QUEUED",
      mode: "DEMO",
    },
  });

  // Post 3: Draft Post
  const draftPost = await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      createdById: user.id,
      title: "Weekend Butter Croissant & Cappuccino Combo",
      content: "Freshly baked almond croissants paired with our signature Brazilian roast cappuccino. Coming this Saturday morning.",
      status: "DRAFT",
      targetPlatforms: "INSTAGRAM,FACEBOOK",
      isDemo: true,
      mode: "DEMO",
    },
  });

  await prisma.postMedia.create({
    data: { postId: draftPost.id, mediaAssetId: media3.id, position: 0 },
  });

  await prisma.postVariant.create({
    data: {
      postId: draftPost.id,
      platform: "INSTAGRAM",
      socialAccountId: igAccount.id,
      caption: "Weekend breakfast just found its standard. Warm, flakey almond croissants + velvety Brazilian roast cappuccino. 🥐☕",
      hashtags: "#CroissantLove #BengaluruFoodies #WeekendBrunch",
      mediaUrls: media3.storageUrl,
      status: "DRAFT",
      isDemo: true,
    },
  });

  // Post 4: Failed Attempt Post (for Demonstrating Error Handling & Retry)
  const failedPost = await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      createdById: user.id,
      title: "Flash Flash Happy Hour 4PM - 6PM",
      content: "Get 20% off all manual drip brews between 4 PM and 6 PM today! Flash this post to your barista.",
      status: "FAILED",
      targetPlatforms: "X",
      scheduledAt: new Date(Date.now() - 4 * 60 * 60 * 1000),
      isDemo: true,
      mode: "DEMO",
    },
  });

  await prisma.postVariant.create({
    data: {
      postId: failedPost.id,
      platform: "X",
      socialAccountId: xAccount.id,
      caption: "Get 20% off all manual drip brews between 4 PM and 6 PM today! Flash this post to your barista. ☕⚡",
      status: "FAILED",
      errorMessage: "Simulated token expired or rate limit encountered. Tap retry to re-dispatch.",
    },
  });

  await prisma.publishingAttempt.create({
    data: {
      postId: failedPost.id,
      platform: "X",
      status: "FAILED",
      errorMessage: "Platform API connection timed out. Automatic retry scheduled.",
      latencyMs: 1420,
      isSimulated: true,
    },
  });

  // 9. Content Templates
  const sampleTemplates = [
    {
      title: "Weekend Special Promo",
      category: "Promotion",
      targetPlatform: "INSTAGRAM",
      description: "High-converting promotional framework with urgency hook and clear redemption instructions.",
      captionTemplate: "🔥 This weekend only at {BusinessName}!\n\nTreat yourself to {SpecialOffer} crafted specially for {Audience}.\n\n📅 Valid until Sunday evening.\n📍 Visit us at {Location} or order through link in bio.\n\nTag someone who needs this today! 👇",
      sampleHashtags: "#WeekendVibes #SpecialOffer #LimitedTime #LocalFavorites",
      imagePrompt: "Commercial shot of signature dish or beverage with warm ambient lighting and stylish plating.",
      isSystem: true,
    },
    {
      title: "Behind The Scenes Roastery",
      category: "BehindTheScenes",
      targetPlatform: "ALL",
      description: "Engaging authenticity post highlighting craftsmanship, team passion, and quality ingredients.",
      captionTemplate: "Ever wonder what goes on before we open our doors?\n\nHere’s a sneak peek behind the counter at {BusinessName}. Every day starts with {ProcessDetail}.\n\nWhat’s your favorite behind-the-scenes detail? Let us know below!",
      sampleHashtags: "#BehindTheScenes #Craftsmanship #DailyGrind #SmallBusinessStory",
      imagePrompt: "Candid photograph of coffee roaster beans pouring into cooling tray with steam.",
      isSystem: true,
    },
    {
      title: "Product Launch Announcement",
      category: "Announcement",
      targetPlatform: "LINKEDIN",
      description: "Professional announcement post emphasizing value proposition, craftsmanship, and launch milestones.",
      captionTemplate: "Excited to officially announce our newest milestone: {ProductName}.\n\nOver the past 6 months, our team at {BusinessName} has worked relentlessly to solve {Problem}.\n\nHere is how {ProductName} changes the game for our community:\n👉 Feature 1\n👉 Feature 2\n\nRead the full announcement via the link in the comments.",
      sampleHashtags: "#ProductLaunch #Innovation #Entrepreneurship #Milestone",
      imagePrompt: "Clean, minimalist product reveal against a modern studio background with soft directional shadow.",
      isSystem: true,
    },
    {
      title: "Customer Question & Poll",
      category: "Engagement",
      targetPlatform: "X",
      description: "Conversational question prompt crafted to drive replies, quote tweets, and social buzz.",
      captionTemplate: "Coffee debate of the week:\n\nCold brew in the monsoon or hot pour-over all year round?\n\nDrop your vote below 👇",
      sampleHashtags: "#CoffeeDebate #PollOfTheDay",
      imagePrompt: "Split image comparing hot pour over kettle and iced cold brew glass.",
      isSystem: true,
    },
  ];

  for (const t of sampleTemplates) {
    await prisma.contentTemplate.create({
      data: {
        ...t,
        workspaceId: workspace.id,
      },
    });
  }

  // 10. Pre-seeded 14-day Analytics Snapshots
  const platforms = ["ALL", "INSTAGRAM", "X", "LINKEDIN", "FACEBOOK"];
  const now = new Date();

  for (let i = 14; i >= 0; i--) {
    const snapDate = new Date(now);
    snapDate.setDate(now.getDate() - i);
    snapDate.setHours(0, 0, 0, 0);

    for (const plat of platforms) {
      const baseImpressions = plat === "ALL" ? 4200 : 1100;
      const factor = 1 + Math.sin(i / 2) * 0.3;
      const impressions = Math.floor(baseImpressions * factor + Math.random() * 200);
      const reach = Math.floor(impressions * 0.72);
      const engagements = Math.floor(reach * 0.082);
      const likes = Math.floor(engagements * 0.65);
      const comments = Math.floor(engagements * 0.15);
      const shares = Math.floor(engagements * 0.08);
      const clicks = Math.floor(engagements * 0.12);

      await prisma.analyticsSnapshot.create({
        data: {
          workspaceId: workspace.id,
          date: snapDate,
          platform: plat,
          impressions,
          reach,
          engagements,
          likes,
          comments,
          shares,
          clicks,
          followerCount: 34060 + (14 - i) * 45,
          isDemo: true,
        },
      });
    }
  }

  // 11. Notifications
  await prisma.notification.create({
    data: {
      workspaceId: workspace.id,
      userId: user.id,
      type: "PUBLISH_SUCCESS",
      title: "Post Published to Instagram & Facebook",
      message: 'Your post "Introducing Cascara Nitro Cold Brew" is now live across your connected channels.',
      link: `/dashboard/posts/${publishedPost.id}`,
      read: true,
    },
  });

  await prisma.notification.create({
    data: {
      workspaceId: workspace.id,
      userId: user.id,
      type: "UPCOMING_SCHEDULE",
      title: "Upcoming Scheduled Post",
      message: 'Post "Remote Work Wednesdays at Brew Haven" is queued to publish tomorrow at 10:30 AM.',
      link: `/dashboard/calendar`,
      read: false,
    },
  });

  // 12. Activity Logs
  await prisma.activityLog.create({
    data: {
      workspaceId: workspace.id,
      userId: user.id,
      action: "ACCOUNT_CONNECTED",
      objectType: "SocialAccount",
      objectId: igAccount.id,
      description: "Connected Instagram business profile @brewhavencafe (Demo Mode)",
    },
  });

  await prisma.activityLog.create({
    data: {
      workspaceId: workspace.id,
      userId: user.id,
      action: "POST_SCHEDULED",
      objectType: "Post",
      objectId: scheduledPost.id,
      description: 'Scheduled post "Remote Work Wednesdays" for tomorrow at 10:30 AM',
    },
  });

  console.log("✨ [Social.ai Seeder] Seed completed successfully!");
  console.log("🔑 Demo Login Credentials: demo@social.ai / Password123!");
}

main()
  .catch((e) => {
    console.error("Error seeding database:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
