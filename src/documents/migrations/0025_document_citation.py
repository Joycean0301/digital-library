from django.db import migrations
from django.db import models


class Migration(migrations.Migration):
    dependencies = [
        ("documents", "0024_document_approval"),
    ]

    operations = [
        migrations.AddField(
            model_name="document",
            name="citation",
            field=models.JSONField(
                blank=True,
                default=None,
                help_text="Structured citation metadata stored as CSL-JSON.",
                null=True,
                verbose_name="citation",
            ),
        ),
    ]
